// lib/services/iap/iap_purchase_tracker.dart
import 'dart:async';
import 'package:flutter/services.dart' show PlatformException;
import 'package:flutter_app/services/iap/purchase_not_completed.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:in_app_purchase/in_app_purchase.dart';
import 'package:in_app_purchase_android/billing_client_wrappers.dart'
    show PurchaseStateWrapper;
import 'package:in_app_purchase_android/in_app_purchase_android.dart'
    show GooglePlayPurchaseDetails;
import 'package:in_app_purchase_storekit/in_app_purchase_storekit.dart'
    show SK2PurchaseDetails;

/// Status of [purchase]. The Android plugin marks every purchase it restores as
/// `restored`, even when it has not been paid yet.
PurchaseStatus _statusOf(PurchaseDetails purchase) =>
    purchase is GooglePlayPurchaseDetails &&
        purchase.billingClientPurchase.purchaseState ==
            PurchaseStateWrapper.pending
    ? PurchaseStatus.pending
    : purchase.status;

class IAPPurchaseTracker {
  static final IAPPurchaseTracker _instance = IAPPurchaseTracker._internal();
  factory IAPPurchaseTracker() => _instance;
  IAPPurchaseTracker._internal();

  /// The payment sheet can stay open for minutes: bank approval, a new card or
  /// a forgotten password. After this the purchase is reported as pending.
  static const purchaseTimeout = Duration(minutes: 5);

  final List<PurchaseDetails> _activePurchases = [];
  bool _hasActiveSubscriptionsSynced = false;
  final Set<String> _consumableProductIds = {};
  final Set<String> _subscriptionProductIds = {};
  Timer? _syncDebounceTimer;
  void Function()? _onSubscriptionsUpdated;
  Completer<PurchaseDetails?>? _nextPurchaseUpdateCompleter;
  String? _nextPurchaseUpdateProductId;
  final List<PurchaseDetails> _completedPurchasesSinceReset = [];
  final List<_PurchaseUpdateFailure> _failedPurchasesSinceReset = [];
  bool _trackCompletedPurchasesSinceReset = false;
  Set<String>? _earlierPurchaseKeys;
  String? _checkoutAttemptId;
  final Set<String> _seenPurchaseKeys = {};

  List<PurchaseDetails> get activePurchases => _activePurchases;
  bool get hasActiveSubscriptionsSynced => _hasActiveSubscriptionsSynced;

  List<PurchaseDetails> get pendingCompletionPurchases => _activePurchases
      .where(
        (purchase) =>
            purchase.pendingCompletePurchase && _isCompletedPurchase(purchase),
      )
      .toList();

  void setOnSubscriptionsUpdatedCallback(void Function() callback) {
    _onSubscriptionsUpdated = callback;
  }

  void removeSubscriptionsUpdatedCallback(void Function() callback) {
    if (identical(_onSubscriptionsUpdated, callback)) {
      _onSubscriptionsUpdated = null;
    }
  }

  void setConsumableProductIds(Iterable<String> productIds) {
    _consumableProductIds
      ..clear()
      ..addAll(productIds.map((id) => id.trim()).where((id) => id.isNotEmpty));
  }

  void setSubscriptionProductIds(Iterable<String> productIds) {
    _subscriptionProductIds
      ..clear()
      ..addAll(productIds.map((id) => id.trim()).where((id) => id.isNotEmpty));
  }

  void handlePurchaseUpdates(List<PurchaseDetails> purchaseDetailsList) {
    AppLogger.logDebug(
      'PurchaseTracker processing ${purchaseDetailsList.length} purchases',
    );

    bool hasNewPurchases = false;
    Set<String> processedPurchaseIds = {};
    final failedProductIdsInBatch = purchaseDetailsList
        .where(
          (purchase) =>
              purchase.status == PurchaseStatus.error ||
              purchase.status == PurchaseStatus.canceled,
        )
        .map((purchase) => purchase.productID)
        .toSet();

    for (final purchaseDetails in purchaseDetailsList) {
      final productId = purchaseDetails.productID;
      final purchaseId = _purchaseUpdateKey(purchaseDetails);

      if (processedPurchaseIds.contains(purchaseId)) {
        continue;
      }
      processedPurchaseIds.add(purchaseId);

      final status = _statusOf(purchaseDetails);
      if (status == PurchaseStatus.pending) {
        // Waiting for a parent's approval or a cash payment.
        AppLogger.logDebug('Purchase pending: $productId');
        const error = PurchaseNotCompleted.pending();
        if (_matchesCheckoutAttempt(purchaseDetails)) {
          _trackFailedPurchaseSinceReset(productId, error);
          _failPurchaseUpdateWaiter(purchaseDetails, error);
        }
      } else if (_isCompletedPurchase(purchaseDetails)) {
        AppLogger.logDebug(
          'Purchase ${purchaseDetails.status}: $productId (${purchaseDetails.purchaseID})',
        );
        _trackCompletedPurchaseSinceReset(purchaseDetails);
        if (_isNewCheckoutResult(purchaseDetails) &&
            !failedProductIdsInBatch.contains(productId) &&
            !_hasRecentFailedPurchase(productId)) {
          _completePurchaseUpdateWaiter(purchaseDetails);
        }

        if (!purchaseDetails.pendingCompletePurchase) {
          bool isNewToUs = !_activePurchases.any(
            (p) =>
                p.purchaseID != null &&
                purchaseDetails.purchaseID != null &&
                p.purchaseID == purchaseDetails.purchaseID,
          );

          if (isNewToUs) {
            hasNewPurchases = true;
            AppLogger.logDebug(
              'Found new completed purchase: $productId (${purchaseDetails.purchaseID})',
            );
          }
        } else {
          hasNewPurchases = true;
        }
      } else if (status == PurchaseStatus.error) {
        if (_isGoogleDeveloperError(purchaseDetails.error)) {
          final error = _handleGoogleDeveloperError(purchaseDetails);
          _trackFailedPurchaseSinceReset(productId, error);
        } else {
          final error = PlatformException(
            code: purchaseDetails.error?.code ?? 'purchase_error',
            message:
                purchaseDetails.error?.message ?? 'The store reported an error',
          );
          _trackFailedPurchaseSinceReset(productId, error);
          _failPurchaseUpdateWaiter(purchaseDetails, error);
        }
        AppLogger.logDebug(
          'Purchase error: ${purchaseDetails.error?.code} ${purchaseDetails.error?.message}',
        );
      } else if (status == PurchaseStatus.canceled) {
        const error = PurchaseNotCompleted.canceled();
        _trackFailedPurchaseSinceReset(productId, error);
        _failPurchaseUpdateWaiter(purchaseDetails, error);
        AppLogger.logDebug('Purchase canceled: $productId');
      }
    }

    _updateActivePurchases(purchaseDetailsList);

    if (hasNewPurchases) {
      _hasActiveSubscriptionsSynced = false;
      _onPurchasesReceived();
    }
  }

  bool _isGoogleDeveloperError(IAPError? error) {
    if (error == null) return false;

    final code = error.code.toLowerCase();
    final message = error.message.toLowerCase();

    return code.contains('developer') ||
        message.contains('developererror') ||
        message.contains('developer error');
  }

  StateError _handleGoogleDeveloperError(PurchaseDetails purchase) {
    final error = StateError(
      'Google Play Billing rejected the purchase request for ${purchase.productID}. Please try again later.',
    );

    AppLogger.logError('IAPPurchaseTracker.googleDeveloperError', error);

    _failPurchaseUpdateWaiter(purchase, error);

    _hasActiveSubscriptionsSynced = false;
    return error;
  }

  /// Adds purchases found by a query, without announcing them as new.
  void addPurchases(List<PurchaseDetails> purchases) =>
      _updateActivePurchases(purchases);

  /// The Android query contains the purchases that still exist in Play Billing.
  Set<String> get androidPurchaseKeys => _activePurchases
      .whereType<GooglePlayPurchaseDetails>()
      .map(_purchaseKey)
      .toSet();

  void replaceAndroidPurchases(
    List<PurchaseDetails> purchases,
    Set<String> previous,
  ) {
    final present = purchases.map(_purchaseKey).toSet();
    _activePurchases.removeWhere(
      (purchase) =>
          purchase is GooglePlayPurchaseDetails &&
          previous.contains(_purchaseKey(purchase)) &&
          !present.contains(_purchaseKey(purchase)),
    );
    _updateActivePurchases(purchases);
  }

  void _updateActivePurchases(List<PurchaseDetails> purchases) {
    for (final purchase in purchases.where(_isCompletedPurchase)) {
      final key = _purchaseKey(purchase);
      _seenPurchaseKeys.add(key);
      final index = _activePurchases.indexWhere((p) => _purchaseKey(p) == key);
      if (index < 0) {
        _activePurchases.add(purchase);
      } else {
        // The store's latest answer knows whether the purchase was completed.
        _activePurchases[index] = purchase;
      }
    }
  }

  void _onPurchasesReceived() {
    _hasActiveSubscriptionsSynced = true;

    _syncDebounceTimer?.cancel();

    _syncDebounceTimer = Timer(const Duration(milliseconds: 500), () {
      if (_onSubscriptionsUpdated != null) {
        _onSubscriptionsUpdated!();

        Timer(const Duration(seconds: 2), () {
          clearProcessedConsumables();
        });
      }
    });
  }

  List<PurchaseDetails> getActiveSubscriptions() {
    return _activePurchases;
  }

  List<PurchaseDetails> getOneTimePurchases() {
    if (_subscriptionProductIds.isEmpty) {
      return List<PurchaseDetails>.from(_activePurchases);
    }

    return _activePurchases
        .where(
          (purchase) => !_subscriptionProductIds.contains(purchase.productID),
        )
        .toList();
  }

  bool isConsumablePurchase(PurchaseDetails purchase) {
    return _consumableProductIds.contains(purchase.productID);
  }

  void clearProcessedConsumables() {
    final countBefore = _activePurchases.length;

    _activePurchases.removeWhere(
      (purchase) =>
          isConsumablePurchase(purchase) && !purchase.pendingCompletePurchase,
    );

    final countAfter = _activePurchases.length;

    if (countBefore != countAfter) {
      AppLogger.logDebug(
        'Cleared ${countBefore - countAfter} processed consumable purchases',
      );
    }
  }

  void markPurchaseCompleted(PurchaseDetails purchase) {
    final completedPurchaseKey = _purchaseKey(purchase);

    for (final activePurchase in _activePurchases) {
      if (_purchaseKey(activePurchase) == completedPurchaseKey) {
        activePurchase.pendingCompletePurchase = false;
      }
    }
  }

  void prepareCheckout({String? attemptId}) {
    resetSyncFlag();
    _earlierPurchaseKeys = Set.of(_seenPurchaseKeys);
    _checkoutAttemptId = attemptId;
  }

  void resetSyncFlag() {
    _earlierPurchaseKeys = null;
    _checkoutAttemptId = null;
    _abandonWaiter(const PurchaseNotCompleted.pending());
    _hasActiveSubscriptionsSynced = false;
    _completedPurchasesSinceReset.clear();
    _failedPurchasesSinceReset.clear();
    _trackCompletedPurchasesSinceReset = true;
  }

  Future<PurchaseDetails?> waitForNextPurchaseUpdate({
    String? productId,
    bool includeExisting = false,
    Duration timeout = purchaseTimeout,
  }) async {
    final normalizedProductId = productId?.trim();

    if (includeExisting) {
      final existingPurchase = _findCompletedPurchase(normalizedProductId);
      if (existingPurchase != null) {
        return existingPurchase;
      }
    }

    final recentFailure = _findRecentFailedPurchase(normalizedProductId);
    if (recentFailure != null) {
      throw recentFailure.error;
    }

    final recentPurchase = _findRecentCompletedPurchase(normalizedProductId);
    if (recentPurchase != null) {
      return recentPurchase;
    }

    final pendingCompleter = _nextPurchaseUpdateCompleter;
    if (pendingCompleter != null && !pendingCompleter.isCompleted) {
      final pendingProductId = _nextPurchaseUpdateProductId;
      if (pendingProductId == normalizedProductId) {
        return pendingCompleter.future.timeout(timeout);
      }

      throw StateError('Already waiting for another purchase update');
    }

    final completer = Completer<PurchaseDetails?>();
    _nextPurchaseUpdateCompleter = completer;
    _nextPurchaseUpdateProductId = normalizedProductId;

    try {
      return await completer.future.timeout(timeout);
    } finally {
      if (identical(_nextPurchaseUpdateCompleter, completer)) {
        _nextPurchaseUpdateCompleter = null;
        _nextPurchaseUpdateProductId = null;
      }
    }
  }

  PurchaseDetails? _findCompletedPurchase(String? productId) {
    for (final purchase in _activePurchases) {
      if (_matchesPendingWaiter(purchase, productId) &&
          _isCompletedPurchase(purchase)) {
        return purchase;
      }
    }

    return null;
  }

  PurchaseDetails? _findRecentCompletedPurchase(String? productId) {
    for (final purchase in _completedPurchasesSinceReset.reversed) {
      if (_matchesPendingWaiter(purchase, productId) &&
          _isCompletedPurchase(purchase)) {
        return purchase;
      }
    }

    return null;
  }

  _PurchaseUpdateFailure? _findRecentFailedPurchase(String? productId) {
    for (final failure in _failedPurchasesSinceReset.reversed) {
      if (_matchesProductId(failure.productId, productId)) {
        return failure;
      }
    }

    return null;
  }

  bool _isCompletedPurchase(PurchaseDetails purchase) {
    final status = _statusOf(purchase);
    return status == PurchaseStatus.purchased ||
        status == PurchaseStatus.restored;
  }

  bool _matchesPendingWaiter(PurchaseDetails purchase, String? productId) {
    return productId == null ||
        productId.isEmpty ||
        purchase.productID == productId;
  }

  bool _matchesProductId(String purchaseProductId, String? productId) {
    // Google reports cancellations and errors without a product id. They
    // belong to the purchase in progress; there can be only one.
    return productId == null ||
        productId.isEmpty ||
        purchaseProductId.isEmpty ||
        purchaseProductId == productId;
  }

  bool _hasRecentFailedPurchase(String productId) {
    return _findRecentFailedPurchase(productId) != null;
  }

  void _completePurchaseUpdateWaiter(PurchaseDetails purchase) {
    final completer = _nextPurchaseUpdateCompleter;
    if (completer == null || completer.isCompleted) {
      return;
    }

    if (!_matchesPendingWaiter(purchase, _nextPurchaseUpdateProductId)) {
      return;
    }

    completer.complete(purchase);
    _nextPurchaseUpdateCompleter = null;
    _nextPurchaseUpdateProductId = null;
  }

  bool _isNewCheckoutResult(PurchaseDetails purchase) {
    final earlier = _earlierPurchaseKeys;
    return earlier == null ||
        (purchase.status == PurchaseStatus.purchased &&
            _matchesCheckoutAttempt(purchase) &&
            !earlier.contains(_purchaseKey(purchase)));
  }

  bool _matchesCheckoutAttempt(PurchaseDetails purchase) {
    final attemptId = _checkoutAttemptId;
    if (attemptId == null) return true;
    final reportedId = switch (purchase) {
      SK2PurchaseDetails() => purchase.appAccountToken,
      GooglePlayPurchaseDetails() =>
        purchase.billingClientPurchase.obfuscatedProfileId,
      _ => null,
    };
    return reportedId?.toLowerCase() == attemptId.toLowerCase();
  }

  void _trackCompletedPurchaseSinceReset(PurchaseDetails purchase) {
    if (!_trackCompletedPurchasesSinceReset ||
        !_isNewCheckoutResult(purchase)) {
      return;
    }

    _completedPurchasesSinceReset.add(purchase);
  }

  void _trackFailedPurchaseSinceReset(String productId, Object error) {
    if (!_trackCompletedPurchasesSinceReset) {
      return;
    }

    _failedPurchasesSinceReset.add(
      _PurchaseUpdateFailure(productId: productId, error: error),
    );
  }

  void _failPurchaseUpdateWaiter(PurchaseDetails purchase, Object error) {
    final completer = _nextPurchaseUpdateCompleter;
    if (completer == null || completer.isCompleted) {
      return;
    }

    if (_matchesProductId(purchase.productID, _nextPurchaseUpdateProductId)) {
      _abandonWaiter(error);
    }
  }

  void _abandonWaiter(Object error) {
    final completer = _nextPurchaseUpdateCompleter;
    _nextPurchaseUpdateCompleter = null;
    _nextPurchaseUpdateProductId = null;
    if (completer != null && !completer.isCompleted) {
      completer.completeError(error);
    }
  }

  void reset() {
    _earlierPurchaseKeys = null;
    _checkoutAttemptId = null;
    _seenPurchaseKeys.clear();
    _activePurchases.clear();
    _hasActiveSubscriptionsSynced = false;
    _syncDebounceTimer?.cancel();
    _abandonWaiter(const PurchaseNotCompleted.canceled());
    _completedPurchasesSinceReset.clear();
    _failedPurchasesSinceReset.clear();
    _trackCompletedPurchasesSinceReset = false;
  }

  String _purchaseKey(PurchaseDetails purchase) {
    if (purchase is GooglePlayPurchaseDetails) {
      return purchase.verificationData.serverVerificationData;
    }
    final purchaseId = purchase.purchaseID;
    if (purchaseId != null && purchaseId.isNotEmpty) {
      return purchaseId;
    }

    final verificationToken = purchase.verificationData.serverVerificationData;
    if (verificationToken.isNotEmpty) {
      return verificationToken;
    }

    return purchase.productID;
  }

  String _purchaseUpdateKey(PurchaseDetails purchase) {
    return '${purchase.status}:${_purchaseKey(purchase)}';
  }

  void dispose() {
    _syncDebounceTimer?.cancel();
    _onSubscriptionsUpdated = null;
  }
}

class _PurchaseUpdateFailure {
  const _PurchaseUpdateFailure({required this.productId, required this.error});

  final String productId;
  final Object error;
}
