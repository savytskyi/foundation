import 'package:flutter_app/models/subscription_model.dart';
import 'package:flutter_app/services/iap/apple_storekit2_client.dart';
import 'package:flutter_app/services/iap/apple_storekit2_transaction.dart';
import 'package:flutter_app/services/iap_service.dart';
import 'package:flutter_app/services/subscription_sync_service.dart';
import 'package:in_app_purchase/in_app_purchase.dart';

PurchaseDetails buildPurchase({
  required String productId,
  String? purchaseId,
  PurchaseStatus status = PurchaseStatus.purchased,
}) {
  return PurchaseDetails(
    purchaseID: purchaseId ?? 'purchase_$productId',
    productID: productId,
    verificationData: PurchaseVerificationData(
      localVerificationData: 'local',
      serverVerificationData: 'token_$productId',
      source: 'test',
    ),
    transactionDate: DateTime.now().millisecondsSinceEpoch.toString(),
    status: status,
  );
}

class FakeIAPService implements IAPService {
  bool available = false;
  bool initialized = false;
  int initializeCallCount = 0;
  int loadProductsCallCount = 0;
  int purchaseProductCallCount = 0;
  int restorePurchasesCallCount = 0;
  final List<String?> waitProductIds = [];
  final Set<String> subscriptionProductIds = {};
  final Set<String> consumableProductIds = {};
  Set<String> loadedProductIds = {};
  Object? purchaseProductError;
  Object? restorePurchasesError;
  Object? waitError;
  PurchaseDetails? nextPurchaseUpdate;
  List<ProductDetails> productsToLoad = const [];
  String? lastPurchasedProductId;
  String? lastPurchasedUserId;
  bool? lastPurchasedConsumable;
  String? lastRestoredUserId;

  @override
  int accountGeneration = 0;

  @override
  List<PurchaseDetails> get activePurchases => [];

  @override
  bool get hasActiveSubscriptionsSynced => false;

  @override
  bool get isAvailable => available;

  @override
  bool get isInitialized => initialized;

  @override
  void clearProcessedConsumables() {}

  @override
  Future<void> completeSyncedPurchases({
    Set<String> appleTransactionIds = const <String>{},
  }) async {}

  @override
  void dispose() {}

  @override
  List<PurchaseDetails> getActiveSubscriptions() => [];

  @override
  List<PurchaseDetails> getOneTimePurchases() => [];

  @override
  Future<bool> initialize() async {
    initializeCallCount += 1;
    initialized = true;
    return true;
  }

  @override
  Future<List<ProductDetails>> loadProducts(Set<String> productIds) async {
    loadProductsCallCount += 1;
    loadedProductIds = productIds;
    return productsToLoad;
  }

  @override
  Future<PurchaseDetails?> purchaseProduct(
    String productId,
    String userId,
    bool isConsumable, {
    String? attemptId,
    ProductDetails? displayedOffer,
  }) async {
    purchaseProductCallCount += 1;
    lastPurchasedProductId = productId;
    lastPurchasedUserId = userId;
    lastPurchasedConsumable = isConsumable;

    if (purchaseProductError != null) {
      throw purchaseProductError!;
    }

    return null;
  }

  @override
  Future<PurchaseDetails?> purchaseSubscription(
    String productId,
    String userId, {
    String? attemptId,
    ProductDetails? displayedOffer,
  }) => purchaseProduct(
    productId,
    userId,
    false,
    attemptId: attemptId,
    displayedOffer: displayedOffer,
  );

  @override
  void reset() {}

  @override
  Future<void> restorePurchases(String userId) async {
    restorePurchasesCallCount += 1;
    lastRestoredUserId = userId;

    if (restorePurchasesError != null) {
      throw restorePurchasesError!;
    }
  }

  @override
  void setConsumableProductIds(Iterable<String> productIds) {
    consumableProductIds
      ..clear()
      ..addAll(productIds);
  }

  @override
  void setOnSubscriptionsUpdatedCallback(void Function() callback) {}

  @override
  void removeSubscriptionsUpdatedCallback(void Function() callback) {}

  @override
  void setSubscriptionProductIds(Iterable<String> productIds) {
    subscriptionProductIds
      ..clear()
      ..addAll(productIds);
  }

  @override
  Future<void> refreshAndroidPurchases() async {}

  @override
  Future<PurchaseDetails> waitForPurchase(String productId) async {
    waitProductIds.add(productId);
    if (waitError != null) throw waitError!;
    return nextPurchaseUpdate ?? buildPurchase(productId: productId);
  }

  @override
  Future<PurchaseDetails?> waitForNextPurchaseUpdate({
    String? productId,
    bool includeExisting = false,
    Duration timeout = Duration.zero,
  }) => waitForPurchase(productId ?? '');
}

class FakeSubscriptionSyncService implements SubscriptionSyncService {
  bool initialized = false;
  int initializeCallCount = 0;
  int syncCallCount = 0;
  final Set<String> subscriptionProductIds = {};
  List<Subscription> syncResult = [];
  Object? syncError;
  String? lastPurchasedProductId;
  bool? lastReportNotOwned;

  @override
  Future<void> initialize() async {
    initializeCallCount += 1;
    initialized = true;
  }

  @override
  bool get isInitialized => initialized;

  @override
  void setSubscriptionProductIds(Iterable<String> productIds) {
    subscriptionProductIds
      ..clear()
      ..addAll(productIds);
  }

  @override
  Future<List<Subscription>> syncPurchase(
    PurchaseDetails purchase, {
    required bool subscription,
  }) {
    lastPurchasedProductId = purchase.productID;
    return syncSubscriptions();
  }

  @override
  Future<List<Subscription>> recoverOwnedPurchase(String productId) {
    lastPurchasedProductId = productId;
    return syncSubscriptions(reportNotOwned: true);
  }

  @override
  Future<List<Subscription>> syncSubscriptions({
    bool reportNotOwned = false,
  }) async {
    syncCallCount += 1;
    lastReportNotOwned = reportNotOwned;
    final error = syncError;
    if (error != null) {
      throw error;
    }
    return syncResult;
  }
}

class FakeAppleStoreKit2Client implements AppleStoreKit2Client {
  bool enableResult = true;
  int enableCallCount = 0;
  int syncCallCount = 0;
  List<AppleStoreKit2Transaction> transactions = [];
  List<AppleStoreKit2Transaction> unfinished = [];
  final List<String> finishedIds = [];

  @override
  Future<bool> enableStoreKit2() async {
    enableCallCount += 1;
    return enableResult;
  }

  @override
  Future<List<AppleStoreKit2Transaction>> getTransactions() async =>
      transactions;

  @override
  Future<List<AppleStoreKit2Transaction>> getUnfinishedTransactions() async =>
      unfinished;

  @override
  Future<void> finishTransaction(String transactionId) async =>
      finishedIds.add(transactionId);

  @override
  Future<void> syncStore() async => syncCallCount += 1;
}
