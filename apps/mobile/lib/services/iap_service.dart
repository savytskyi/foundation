// lib/services/iap_service.dart
import 'dart:async';
import 'package:flutter_app/config/app_constants.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/iap/iap_core.dart';
import 'package:flutter_app/services/iap/iap_product_loader.dart';
import 'package:flutter_app/services/iap/iap_purchase_manager.dart';
import 'package:flutter_app/services/iap/iap_purchase_tracker.dart';
import 'package:flutter_app/services/iap/purchase_not_completed.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:in_app_purchase/in_app_purchase.dart';

class IAPService {
  static final IAPService _instance = IAPService._internal();
  factory IAPService() => _instance;
  IAPService._internal() {
    _purchaseTracker.setConsumableProductIds([ProductID.credits]);
    _purchaseTracker.setSubscriptionProductIds([
      SubscriptionID.annual,
      SubscriptionID.monthly,
    ]);
  }

  // Composed services
  final IAPCore _core = IAPCore();
  final IAPProductLoader _productLoader = IAPProductLoader();
  final IAPPurchaseManager _purchaseManager = IAPPurchaseManager();
  final IAPPurchaseTracker _purchaseTracker = IAPPurchaseTracker();

  int _accountGeneration = 0;
  Future<bool>? _initializing;
  int get accountGeneration => _accountGeneration;

  // Public API - maintaining exact compatibility
  bool get isInitialized => _core.isInitialized;
  bool get isAvailable => _core.isAvailable;
  bool get hasActiveSubscriptionsSynced =>
      _purchaseTracker.hasActiveSubscriptionsSynced;
  List<PurchaseDetails> get activePurchases => _purchaseTracker.activePurchases;

  void setOnSubscriptionsUpdatedCallback(void Function() callback) {
    _purchaseTracker.setOnSubscriptionsUpdatedCallback(callback);
  }

  void removeSubscriptionsUpdatedCallback(void Function() callback) {
    _purchaseTracker.removeSubscriptionsUpdatedCallback(callback);
  }

  void setConsumableProductIds(Iterable<String> productIds) {
    _purchaseTracker.setConsumableProductIds(productIds);
  }

  void setSubscriptionProductIds(Iterable<String> productIds) {
    _purchaseTracker.setSubscriptionProductIds(productIds);
  }

  Future<bool> initialize() {
    final pending = _initializing;
    if (pending != null) return pending;
    if (_core.isInitialized) return Future.value(true);
    return _initializing ??= _initializeStream().whenComplete(() {
      _initializing = null;
    });
  }

  Future<bool> _initializeStream() async {
    final success = await _core.initialize();
    if (success) {
      _purchaseManager.initialize(_purchaseTracker.handlePurchaseUpdates);
      AppLogger.logDebug('IAPService initialized with split architecture');
    }
    return success;
  }

  Future<List<ProductDetails>> loadProducts(Set<String> productIds) async {
    return await _productLoader.loadProducts(productIds);
  }

  Future<void> restorePurchases(String userId) async {
    _purchaseTracker.resetSyncFlag();
    await _purchaseManager.restorePurchases(userId);
  }

  /// Adds purchases made while the app was closed or that were interrupted.
  Future<void> refreshAndroidPurchases() async {
    try {
      final generation = accountGeneration;
      final previous = _purchaseTracker.androidPurchaseKeys;
      final purchases = await _purchaseManager.queryAndroidPurchases();
      if (generation == accountGeneration) {
        _purchaseTracker.replaceAndroidPurchases(purchases, previous);
      }
    } catch (e) {
      AppLogger.logError('IAPService.refreshAndroidPurchases', e);
    }
  }

  Future<void> completeSyncedPurchases({
    Set<String> appleTransactionIds = const <String>{},
  }) async {
    if (PlatformHelper.isAndroid || appleTransactionIds.isEmpty) {
      return;
    }

    final purchasesToComplete = _purchaseTracker.pendingCompletionPurchases
        .where((purchase) => appleTransactionIds.contains(purchase.purchaseID))
        .toList();

    var completedCount = 0;
    for (final purchase in purchasesToComplete) {
      try {
        await _purchaseManager.completePurchase(purchase);
        _purchaseTracker.markPurchaseCompleted(purchase);
        completedCount += 1;
      } catch (e) {
        AppLogger.logError('IAPService.completeSyncedPurchases', e);
      }
    }

    if (completedCount > 0) {
      _purchaseTracker.clearProcessedConsumables();
      AppLogger.logDebug(
        'IAPService.completeSyncedPurchases',
        message: 'Completed $completedCount synced purchases',
      );
    }
  }

  List<PurchaseDetails> getActiveSubscriptions() {
    return _purchaseTracker.getActiveSubscriptions();
  }

  Future<PurchaseDetails?> waitForNextPurchaseUpdate({
    String? productId,
    bool includeExisting = false,
    Duration timeout = IAPPurchaseTracker.purchaseTimeout,
  }) {
    return _purchaseTracker.waitForNextPurchaseUpdate(
      productId: productId,
      includeExisting: includeExisting,
      timeout: timeout,
    );
  }

  /// Waits until the store has taken the payment for [productId]. Throws
  /// [PurchaseNotCompleted] when it was canceled or needs more time.
  Future<PurchaseDetails> waitForPurchase(String productId) async {
    try {
      final purchase = await waitForNextPurchaseUpdate(productId: productId);
      if (purchase != null && purchase.productID == productId) return purchase;
    } on TimeoutException {
      // Reported as pending below.
    }
    throw const PurchaseNotCompleted.pending();
  }

  Future<PurchaseDetails?> purchaseSubscription(
    String productId,
    String userId, {
    String? attemptId,
    ProductDetails? displayedOffer,
  }) async {
    final generation = accountGeneration;
    final products = await _productLoader.loadProducts({productId});
    if (generation != accountGeneration) {
      throw const PurchaseNotCompleted.canceled();
    }
    _requireDisplayedOffer(products, displayedOffer);
    _purchaseTracker.prepareCheckout(attemptId: attemptId);
    await _purchaseManager.purchaseSubscription(
      productId,
      userId,
      products,
      attemptId: attemptId,
    );
    return null;
  }

  Future<PurchaseDetails?> purchaseProduct(
    String productId,
    String userId,
    bool isConsumable, {
    String? attemptId,
    ProductDetails? displayedOffer,
  }) async {
    final generation = accountGeneration;
    final products = await _productLoader.loadProducts({productId});
    if (generation != accountGeneration) {
      throw const PurchaseNotCompleted.canceled();
    }
    _requireDisplayedOffer(products, displayedOffer);
    _purchaseTracker.prepareCheckout(attemptId: attemptId);
    await _purchaseManager.purchaseProduct(
      productId,
      userId,
      isConsumable,
      products,
      attemptId: attemptId,
    );
    return null;
  }

  void _requireDisplayedOffer(
    List<ProductDetails> products,
    ProductDetails? displayed,
  ) {
    if (displayed == null) return;
    final current = products
        .where((product) => product.id == displayed.id)
        .firstOrNull;
    if (current == null ||
        current.currencyCode != displayed.currencyCode ||
        current.price != displayed.price ||
        current.rawPrice != displayed.rawPrice) {
      throw const ApiException(
        'The store price changed. Review the current offer and confirm again.',
        code: 'OFFER_CHANGED',
      );
    }
  }

  List<PurchaseDetails> getOneTimePurchases() {
    return _purchaseTracker.getOneTimePurchases();
  }

  void clearProcessedConsumables() {
    _purchaseTracker.clearProcessedConsumables();
  }

  void reset() {
    _accountGeneration++;
    // Product IDs describe the catalog. Only receipts and in-flight checkout
    // state belong to the account that is leaving.
    _purchaseTracker.reset();
  }

  void dispose() {
    _purchaseManager.dispose();
    _purchaseTracker.dispose();
  }
}
