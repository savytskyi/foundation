import 'package:in_app_purchase/in_app_purchase.dart';
// lib/services/subscription_sync_service.dart
import 'dart:async';
import 'package:flutter/foundation.dart' show visibleForTesting;
import 'package:flutter_app/models/subscription_model.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/attribution_service.dart';
import 'package:flutter_app/services/iap/apple_storekit2_client.dart';
import 'package:flutter_app/services/iap/apple_storekit2_transaction.dart';
import 'package:flutter_app/services/iap/purchase_not_completed.dart';
import 'package:flutter_app/services/iap_service.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:package_info_plus/package_info_plus.dart';

/// Service to synchronize subscription state and one-time purchases between the app and backend
class SubscriptionSyncService {
  SubscriptionSyncService({
    required ApiClient apiClient,
    IAPService? iapService,
    AppleStoreKit2Client? appleStoreKit2Client,
  }) : _apiClient = apiClient,
       _iapService = iapService ?? IAPService(),
       _appleStoreKit2Client =
           appleStoreKit2Client ?? AppleStoreKit2Client.instance;

  @visibleForTesting
  factory SubscriptionSyncService.test({
    required ApiClient apiClient,
    required IAPService iapService,
    required AppleStoreKit2Client appleStoreKit2Client,
  }) => SubscriptionSyncService(
    apiClient: apiClient,
    iapService: iapService,
    appleStoreKit2Client: appleStoreKit2Client,
  );

  // Service dependencies
  final IAPService _iapService;
  final AppleStoreKit2Client _appleStoreKit2Client;
  final ApiClient _apiClient;
  String? _androidPackageName;
  final Set<String> _subscriptionProductIds = {};

  // Flag to track if initialization is complete
  bool _isInitialized = false;

  bool get isInitialized => _isInitialized;

  void setSubscriptionProductIds(Iterable<String> productIds) {
    _subscriptionProductIds
      ..clear()
      ..addAll(productIds.map((id) => id.trim()).where((id) => id.isNotEmpty));
  }

  // Initialize the service
  Future<void> initialize() async {
    if (_isInitialized) return;

    // Initialize the IAP service first
    await _iapService.initialize();

    if (PlatformHelper.isAndroid) {
      try {
        final info = await PackageInfo.fromPlatform();
        _androidPackageName = info.packageName;
      } catch (e) {
        AppLogger.logError('SubscriptionSyncService.initialize', e);
      }
    }

    // Mark as initialized
    _isInitialized = true;
  }

  Future<void> _lastSync = Future.value();

  /// Sends the purchases of this device to the backend, which verifies them with
  /// the store, and completes those the backend has processed.
  ///
  /// Restore may report foreign and retryable receipts. Background sync does
  /// not turn an individual store failure into an account-level error.
  Future<List<Subscription>> syncSubscriptions({bool reportNotOwned = false}) {
    return _enqueue(reportNotOwned: reportNotOwned);
  }

  /// The store reports this item was bought earlier. A receipt for the item
  /// confirms restored ownership without treating it as a new sale.
  Future<List<Subscription>> recoverOwnedPurchase(String productId) =>
      _enqueue(ownedProductId: productId);

  /// A new purchase requires positive evidence for the exact provider reference.
  Future<List<Subscription>> syncPurchase(
    PurchaseDetails purchase, {
    required bool subscription,
  }) {
    final provider = PlatformHelper.isAndroid ? 'GOOGLE' : 'APPLE';
    final reference =
        (provider == 'GOOGLE'
                ? purchase.verificationData.serverVerificationData
                : purchase.purchaseID ?? '')
            .trim();
    if (reference.isEmpty) throw const PurchaseNotCompleted.pending();
    return _enqueue(
      target: (
        provider: provider,
        reference: reference,
        productId: purchase.productID,
        subscription: subscription,
      ),
    );
  }

  Future<List<Subscription>> _enqueue({
    String? ownedProductId,
    bool reportNotOwned = false,
    ({String provider, String reference, String productId, bool subscription})?
    target,
  }) {
    final generation = _iapService.accountGeneration;
    final result = _lastSync.then(
      (_) => _sync(
        ownedProductId: ownedProductId,
        reportNotOwned: reportNotOwned,
        target: target,
        generation: generation,
      ),
    );
    _lastSync = result.then<void>((_) {}, onError: (_) {});
    return result;
  }

  Future<List<Subscription>> _sync({
    required String? ownedProductId,
    required bool reportNotOwned,
    required ({
      String provider,
      String reference,
      String productId,
      bool subscription,
    })?
    target,
    required int generation,
  }) async {
    if (generation != _iapService.accountGeneration) {
      throw const PurchaseNotCompleted.pending();
    }
    if (!_iapService.isAvailable) {
      AppLogger.logDebug(
        'IAP is not available on this platform, skipping sync',
      );
      if (target != null || ownedProductId != null) {
        throw const PurchaseNotCompleted.pending();
      }
      return [];
    }

    try {
      final receipts = target == null
          ? <String, dynamic>{
              if (PlatformHelper.isApple) ...await _readApplePurchases(),
              if (PlatformHelper.isAndroid) ...await _readGooglePurchases(),
            }
          : _checkoutReceipt(target);
      final outcome = _SyncOutcome(
        appleTransactionIds: {},
        googlePurchaseTokens: {},
        failures: [],
      );
      var subscriptions = <Subscription>[];
      for (final batch in _receiptBatches(receipts)) {
        if (generation != _iapService.accountGeneration) {
          throw const PurchaseNotCompleted.pending();
        }
        // Partial store snapshots cannot expire subscriptions on the backend.
        final attribution = AttributionService().syncPayload;
        final response = expectMap(
          await _apiClient.post(
            '/api/subscriptions/sync-iap-subscriptions/',
            data: {
              'isFullSync': false,
              ...batch,
              if (attribution.isNotEmpty) 'attribution': attribution,
            },
          ),
        );
        if (generation != _iapService.accountGeneration) {
          throw const PurchaseNotCompleted.pending();
        }
        final included = _SyncOutcome.fromJson(response['iapSync']);
        await _completePurchases(included, generation);
        if (generation != _iapService.accountGeneration) {
          throw const PurchaseNotCompleted.pending();
        }
        outcome.appleTransactionIds.addAll(included.appleTransactionIds);
        outcome.googlePurchaseTokens.addAll(included.googlePurchaseTokens);
        outcome.failures.addAll(included.failures);
        subscriptions = _parseSubscriptions(response['subscriptions'] ?? []);
      }
      if (target != null) {
        for (final failure in outcome.failures) {
          if (failure.provider != target.provider ||
              failure.reference != target.reference) {
            continue;
          }
          if (failure.code == 'NOT_OWNED') {
            throw const PurchaseNotCompleted.notOwned();
          }
          if (failure.code == 'INVALID') {
            throw const PurchaseNotCompleted.invalid();
          }
          throw const PurchaseNotCompleted.pending();
        }
        final processed = target.provider == 'APPLE'
            ? outcome.appleTransactionIds
            : outcome.googlePurchaseTokens;
        if (!processed.contains(target.reference)) {
          throw const PurchaseNotCompleted.pending();
        }
      }
      _reportRefusedPurchases(
        outcome,
        receipts,
        ownedProductId: ownedProductId,
        reportNotOwned: reportNotOwned,
      );

      return subscriptions;
    } catch (e) {
      if (e is! PurchaseNotCompleted) {
        AppLogger.logError('SubscriptionSyncService.syncSubscriptions', e);
      }
      rethrow;
    }
  }

  Map<String, List<Map<String, dynamic>>> _checkoutReceipt(
    ({String provider, String reference, String productId, bool subscription})
    target,
  ) {
    final apple = target.provider == 'APPLE';
    final kind = target.subscription ? 'Subscriptions' : 'Products';
    return {
      '${apple ? 'apple' : 'google'}$kind': [
        {
          (apple ? 'transactionId' : 'purchaseToken'): target.reference,
          'productId': target.productId,
          if (!apple && _androidPackageName != null)
            'packageName': _androidPackageName,
        },
      ],
    };
  }

  /// The server verifies each receipt in sequence. Keep each restore request
  /// small enough to finish within the client's per-request timeout.
  Iterable<Map<String, List<Map<String, dynamic>>>> _receiptBatches(
    Map<String, dynamic> receipts,
  ) sync* {
    const batchSize = 25;
    var batch = <String, List<Map<String, dynamic>>>{};
    var size = 0;
    for (final entry in receipts.entries) {
      for (final receipt in entry.value as List<Map<String, dynamic>>) {
        if (size == batchSize) {
          yield batch;
          batch = {};
          size = 0;
        }
        (batch[entry.key] ??= []).add(receipt);
        size++;
      }
    }
    yield batch;
  }

  /// Completing tells the store that the purchase was delivered. Do that only
  /// for purchases the backend has processed or declared void.
  Future<void> _completePurchases(_SyncOutcome outcome, int generation) async {
    final appleIds = outcome.finishable('APPLE', outcome.appleTransactionIds);
    await _iapService.completeSyncedPurchases(appleTransactionIds: appleIds);
    if (PlatformHelper.isAndroid && outcome.googlePurchaseTokens.isNotEmpty) {
      // The API acknowledges or consumes Google purchases after delivery.
      await _iapService.refreshAndroidPurchases();
    }

    if (!PlatformHelper.isApple || appleIds.isEmpty) return;
    // Purchases from an earlier run of the app are not in the tracker.
    final unfinished = await _appleStoreKit2Client.getUnfinishedTransactions();
    for (final transaction in unfinished) {
      if (generation != _iapService.accountGeneration) return;
      if (!appleIds.contains(transaction.transactionId)) continue;
      try {
        await _appleStoreKit2Client.finishTransaction(
          transaction.transactionId,
        );
      } catch (e) {
        AppLogger.logError('SubscriptionSyncService.finishTransaction', e);
      }
    }
  }

  void _reportRefusedPurchases(
    _SyncOutcome outcome,
    Map<String, dynamic> requestData, {
    required String? ownedProductId,
    required bool reportNotOwned,
  }) {
    if (ownedProductId != null) {
      final references = <String>{
        for (final items in requestData.values.whereType<List>())
          for (final item in items.whereType<Map>())
            if (item['productId'] == ownedProductId)
              '${item['transactionId'] ?? item['purchaseToken']}',
      };
      if (references.any(outcome.isProcessed)) return;
      if (outcome.failures.any(
        (failure) =>
            references.contains(failure.reference) &&
            failure.code == 'NOT_OWNED',
      )) {
        throw const PurchaseNotCompleted.notOwned();
      }
      throw const PurchaseNotCompleted.pending();
    }
    if (reportNotOwned) {
      if (outcome.failures.any((failure) => failure.retryable)) {
        throw const PurchaseNotCompleted.pending();
      }
      if (outcome.failures.any((failure) => failure.code == 'NOT_OWNED')) {
        throw const PurchaseNotCompleted.notOwned();
      }
    }
  }

  Future<Map<String, dynamic>> _readApplePurchases() async {
    final history = await _appleStoreKit2Client.getTransactions();
    final unfinished = await _appleStoreKit2Client.getUnfinishedTransactions();

    // Of a subscription only the latest renewal matters, but every unfinished
    // transaction must be sent, or it can never be finished.
    final latest = <String, AppleStoreKit2Transaction>{};
    final byId = <String, AppleStoreKit2Transaction>{};
    for (final transaction in [...history, ...unfinished]) {
      if (transaction.transactionId.isEmpty || transaction.productId.isEmpty) {
        continue;
      }
      if (!_isSubscription(transaction.productId)) {
        byId[transaction.transactionId] = transaction;
        continue;
      }
      final key = transaction.originalTransactionId.isNotEmpty
          ? transaction.originalTransactionId
          : transaction.transactionId;
      final existing = latest[key];
      if (existing == null || transaction.sortDate.isAfter(existing.sortDate)) {
        latest[key] = transaction;
      }
    }
    for (final transaction in latest.values) {
      if (transaction.transactionId.isNotEmpty &&
          transaction.productId.isNotEmpty) {
        byId[transaction.transactionId] = transaction;
      }
    }

    return _splitByKind(
      {
        for (final transaction in unfinished)
          if (transaction.transactionId.isNotEmpty &&
              transaction.productId.isNotEmpty)
            transaction.transactionId: transaction,
        ...byId,
      }.values,
      subscriptionsKey: 'appleSubscriptions',
      productsKey: 'appleProducts',
      productIdOf: (transaction) => transaction.productId,
      toJson: (transaction) => {
        'transactionId': transaction.transactionId,
        if (transaction.originalTransactionId.isNotEmpty)
          'originalTransactionId': transaction.originalTransactionId,
        'productId': transaction.productId,
        // Only what Apple signed. A purchase without it may belong to someone
        // else, which the backend has to decide.
        if (transaction.appAccountToken != null)
          'appAccountToken': transaction.appAccountToken,
      },
    );
  }

  Future<Map<String, dynamic>> _readGooglePurchases() async {
    await _iapService.refreshAndroidPurchases();
    final packageName = _androidPackageName;
    final purchases = _iapService.getActiveSubscriptions().where(
      (purchase) =>
          purchase.verificationData.serverVerificationData.isNotEmpty &&
          purchase.productID.isNotEmpty,
    );
    if (packageName == null || packageName.isEmpty) return const {};

    return _splitByKind(
      purchases,
      subscriptionsKey: 'googleSubscriptions',
      productsKey: 'googleProducts',
      productIdOf: (purchase) => purchase.productID,
      toJson: (purchase) => {
        'purchaseToken': purchase.verificationData.serverVerificationData,
        'productId': purchase.productID,
        'packageName': packageName,
      },
    );
  }

  bool _isSubscription(String productId) =>
      _subscriptionProductIds.contains(productId);

  Map<String, dynamic> _splitByKind<T>(
    Iterable<T> purchases, {
    required String subscriptionsKey,
    required String productsKey,
    required String Function(T purchase) productIdOf,
    required Map<String, dynamic> Function(T purchase) toJson,
  }) {
    final subscriptions = <Map<String, dynamic>>[];
    final products = <Map<String, dynamic>>[];
    for (final purchase in purchases) {
      (_isSubscription(productIdOf(purchase)) ? subscriptions : products).add(
        toJson(purchase),
      );
    }
    return {
      if (subscriptions.isNotEmpty) subscriptionsKey: subscriptions,
      if (products.isNotEmpty) productsKey: products,
    };
  }

  /// Parse subscription objects from JSON response
  List<Subscription> _parseSubscriptions(List<dynamic> subscriptionsJson) {
    return subscriptionsJson
        .map((json) => Subscription.fromJson(json))
        .toList();
  }
}

/// What the backend did with each purchase it was sent.
class _SyncOutcome {
  final Set<String> appleTransactionIds;
  final Set<String> googlePurchaseTokens;
  final List<({String provider, String reference, String code, bool retryable})>
  failures;

  const _SyncOutcome({
    this.appleTransactionIds = const {},
    this.googlePurchaseTokens = const {},
    this.failures = const [],
  });

  factory _SyncOutcome.fromJson(dynamic json) {
    if (json is! Map) return const _SyncOutcome();
    return _SyncOutcome(
      appleTransactionIds: _strings(json['appleTransactionIds']),
      googlePurchaseTokens: _strings(json['googlePurchaseTokens']),
      failures: [
        if (json['failures'] is List)
          for (final failure in (json['failures'] as List).whereType<Map>())
            (
              provider: '${failure['provider']}'.toUpperCase(),
              reference: '${failure['reference']}',
              code: '${failure['code']}',
              retryable: failure['retryable'] == true,
            ),
      ],
    );
  }

  static Set<String> _strings(dynamic value) => value is List
      ? value
            .whereType<String>()
            .map((id) => id.trim())
            .where((id) => id.isNotEmpty)
            .toSet()
      : {};

  bool isProcessed(String reference) =>
      appleTransactionIds.contains(reference) ||
      googlePurchaseTokens.contains(reference);

  Set<String> finishable(String provider, Set<String> processed) => {
    ...processed,
    for (final failure in failures)
      if (failure.provider == provider && failure.code == 'INVALID')
        failure.reference,
  };
}
