import 'dart:async';

import 'package:flutter/foundation.dart'
    show TargetPlatform, debugDefaultTargetPlatformOverride;
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/config/app_constants.dart';
import 'package:flutter_app/services/iap/apple_storekit2_client.dart';
import 'package:flutter_app/services/iap/iap_core.dart';
import 'package:flutter_app/services/iap/iap_product_loader.dart';
import 'package:flutter_app/services/iap/iap_purchase_manager.dart';
import 'package:flutter_app/services/iap_service.dart';
import 'package:in_app_purchase_android/billing_client_wrappers.dart';
import 'package:in_app_purchase_android/in_app_purchase_android.dart';
import 'package:in_app_purchase/in_app_purchase.dart';
import 'package:in_app_purchase_platform_interface/in_app_purchase_platform_interface.dart';
import 'package:plugin_platform_interface/plugin_platform_interface.dart';

import '../support/iap_fakes.dart';

class TestInAppPurchasePlatform extends Fake
    with MockPlatformInterfaceMixin
    implements InAppPurchasePlatform {
  TestInAppPurchasePlatform({this.isAvailableResult = true});

  bool isAvailableResult;
  int isAvailableCallCount = 0;
  int queryProductDetailsCallCount = 0;
  ProductDetailsResponse? nextResponse;
  final StreamController<List<PurchaseDetails>> _purchaseController =
      StreamController.broadcast();
  final List<PurchaseParam> nonConsumablePurchases = [];
  final List<PurchaseParam> consumablePurchases = [];
  final List<bool> consumableAutoConsumeValues = [];
  PurchaseDetails? completedPurchase;
  Future<ProductDetailsResponse> Function(Set<String>)? onQuery;
  String? restoredUserId;
  Object? restoreError;

  void addPurchaseUpdate(List<PurchaseDetails> purchases) {
    _purchaseController.add(purchases);
  }

  void addPurchaseError(Object error) {
    _purchaseController.addError(error);
  }

  Future<void> dispose() async {
    if (!_purchaseController.isClosed) {
      await _purchaseController.close();
    }
  }

  @override
  Stream<List<PurchaseDetails>> get purchaseStream =>
      _purchaseController.stream;

  @override
  Future<bool> isAvailable() async {
    isAvailableCallCount += 1;
    return isAvailableResult;
  }

  @override
  Future<ProductDetailsResponse> queryProductDetails(
    Set<String> identifiers,
  ) async {
    queryProductDetailsCallCount += 1;
    if (onQuery case final query?) return query(identifiers);
    return nextResponse ??
        ProductDetailsResponse(
          productDetails: [],
          notFoundIDs: identifiers.toList(),
        );
  }

  @override
  Future<bool> buyNonConsumable({required PurchaseParam purchaseParam}) async {
    nonConsumablePurchases.add(purchaseParam);
    return true;
  }

  @override
  Future<bool> buyConsumable({
    required PurchaseParam purchaseParam,
    bool autoConsume = true,
  }) async {
    consumablePurchases.add(purchaseParam);
    consumableAutoConsumeValues.add(autoConsume);
    return true;
  }

  @override
  Future<void> restorePurchases({String? applicationUserName}) async {
    final error = restoreError;
    if (error != null) {
      throw error;
    }
    restoredUserId = applicationUserName;
  }

  @override
  Future<void> completePurchase(PurchaseDetails purchase) async {
    completedPurchase = purchase;
  }
}

class TestAndroidPlatformAddition extends Fake
    implements InAppPurchaseAndroidPlatformAddition {
  final List<PurchaseDetails> consumedPurchases = [];
  BillingResponse consumeResponse = BillingResponse.ok;
  String? consumeDebugMessage;

  @override
  Future<BillingResultWrapper> consumePurchase(PurchaseDetails purchase) async {
    consumedPurchases.add(purchase);
    return BillingResultWrapper(
      responseCode: consumeResponse,
      debugMessage: consumeDebugMessage,
    );
  }
}

ProductDetails _buildProduct(String id) {
  return ProductDetails(
    id: id,
    title: 'Title $id',
    description: 'Description $id',
    price: '\$1.00',
    rawPrice: 1.0,
    currencyCode: 'USD',
  );
}

PurchaseDetails _buildPurchase({
  required String productId,
  required String verificationData,
  String? purchaseId,
  PurchaseStatus status = PurchaseStatus.purchased,
  bool pendingCompletePurchase = false,
  IAPError? error,
}) {
  final purchase = PurchaseDetails(
    purchaseID: purchaseId,
    productID: productId,
    verificationData: PurchaseVerificationData(
      localVerificationData: 'local',
      serverVerificationData: verificationData,
      source: 'test',
    ),
    transactionDate: DateTime.now().millisecondsSinceEpoch.toString(),
    status: status,
  );
  purchase.pendingCompletePurchase = pendingCompletePurchase;
  purchase.error = error;
  return purchase;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late TestInAppPurchasePlatform fakePlatform;
  late TestAndroidPlatformAddition fakeAndroidAddition;
  late FakeAppleStoreKit2Client fakeAppleStoreKit2Client;
  InAppPurchasePlatform? originalPlatform;
  InAppPurchasePlatformAddition? originalPlatformAddition;

  setUp(() {
    try {
      originalPlatform = InAppPurchasePlatform.instance;
    } catch (_) {
      originalPlatform = null;
    }
    originalPlatformAddition = InAppPurchasePlatformAddition.instance;
    fakePlatform = TestInAppPurchasePlatform();
    fakeAndroidAddition = TestAndroidPlatformAddition();
    fakeAppleStoreKit2Client = FakeAppleStoreKit2Client();
    AppleStoreKit2Client.setInstance(fakeAppleStoreKit2Client);
    debugDefaultTargetPlatformOverride = TargetPlatform.linux;
    InAppPurchasePlatform.instance = fakePlatform;
    InAppPurchasePlatformAddition.instance = fakeAndroidAddition;
    InAppPurchase.instance;
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    IAPCore().resetForTests();
    IAPService().reset();
  });

  tearDown(() async {
    IAPPurchaseManager().dispose();
    IAPService().dispose();
    IAPService().reset();
    debugDefaultTargetPlatformOverride = null;
    if (originalPlatform != null) {
      InAppPurchasePlatform.instance = originalPlatform!;
    }
    InAppPurchasePlatformAddition.instance = originalPlatformAddition;
    AppleStoreKit2Client.resetInstance();
    await fakePlatform.dispose();
  });

  group('IAPCore', () {
    test(
      'initialize returns false when platform does not support IAP',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.linux;
        IAPCore().resetForTests();

        fakePlatform.isAvailableResult = true;
        final result = await IAPCore().initialize();

        expect(result, isFalse);
        expect(IAPCore().isInitialized, isFalse);
        expect(fakePlatform.isAvailableCallCount, 0);
      },
    );

    test('initialize returns false when store is unavailable', () async {
      fakePlatform.isAvailableResult = false;

      final result = await IAPCore().initialize();

      expect(result, isFalse);
      expect(IAPCore().isInitialized, isFalse);
      expect(fakePlatform.isAvailableCallCount, 1);
    });

    test('initialize succeeds and does not recheck availability', () async {
      fakePlatform.isAvailableResult = true;

      final first = await IAPCore().initialize();
      final callCountAfterInit = fakePlatform.isAvailableCallCount;
      final second = await IAPCore().initialize();

      expect(first, isTrue);
      expect(second, isTrue);
      expect(IAPCore().isInitialized, isTrue);
      expect(callCountAfterInit, 1);
      expect(fakePlatform.isAvailableCallCount, 1);
    });

    test(
      'initialize returns cached availability after initialization',
      () async {
        fakePlatform.isAvailableResult = true;
        await IAPCore().initialize();

        IAPCore().isAvailable = false;
        final callCountBefore = fakePlatform.isAvailableCallCount;

        final result = await IAPCore().initialize();

        expect(result, isFalse);
        expect(fakePlatform.isAvailableCallCount, callCountBefore);
      },
    );

    test('initialize requires StoreKit 2 on Apple platforms', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      IAPCore().resetForTests();
      fakeAppleStoreKit2Client.enableResult = false;

      final result = await IAPCore().initialize();

      expect(result, isFalse);
      expect(IAPCore().isInitialized, isFalse);
      expect(fakeAppleStoreKit2Client.enableCallCount, 1);
      expect(fakePlatform.isAvailableCallCount, 0);
    });
  });

  group('IAPProductLoader', () {
    test('loadProducts returns empty when core not initialized', () async {
      IAPCore().resetForTests();

      final loader = IAPProductLoader();
      final products = await loader.loadProducts({'sub.annual'});

      expect(products, isEmpty);
      expect(fakePlatform.queryProductDetailsCallCount, 0);
    });

    test('loadProducts returns an immutable store snapshot', () async {
      fakePlatform.isAvailableResult = true;
      await IAPCore().initialize();

      final productA = _buildProduct('sub.annual');
      final productB = _buildProduct(ProductID.credits);
      fakePlatform.nextResponse = ProductDetailsResponse(
        productDetails: [productA, productB],
        notFoundIDs: ['missing'],
      );

      final loader = IAPProductLoader();
      final products = await loader.loadProducts({
        'sub.annual',
        ProductID.credits,
        'missing',
      });

      expect(products.length, 2);
      expect(() => products.clear(), throwsUnsupportedError);
      expect(fakePlatform.queryProductDetailsCallCount, 1);
    });
  });

  for (final subscriptionsFirst in [true, false]) {
    test(
      'purchase works after loading catalogs in order $subscriptionsFirst',
      () async {
        fakePlatform.isAvailableResult = true;
        final service = IAPService();
        await service.initialize();
        fakePlatform.onQuery = (ids) async => ProductDetailsResponse(
          productDetails: ids.map(_buildProduct).toList(),
          notFoundIDs: [],
        );
        const subscription = SubscriptionID.annual;
        const product = ProductID.credits;
        for (final id
            in subscriptionsFirst
                ? [subscription, product]
                : [product, subscription]) {
          await service.loadProducts({id});
        }

        await service.purchaseSubscription(subscription, 'account');
        await service.purchaseProduct(product, 'account', true);

        expect(
          fakePlatform.nonConsumablePurchases.single.productDetails.id,
          subscription,
        );
        expect(
          fakePlatform.consumablePurchases.single.productDetails.id,
          product,
        );
      },
    );
  }

  test('overlapping catalog reads keep each query result', () async {
    fakePlatform.isAvailableResult = true;
    final service = IAPService();
    await service.initialize();
    final pending = Completer<ProductDetailsResponse>();
    fakePlatform.onQuery = (ids) async => ids.contains(SubscriptionID.annual)
        ? pending.future
        : ProductDetailsResponse(
            productDetails: [_buildProduct(ProductID.credits)],
            notFoundIDs: [],
          );
    final first = service.loadProducts({SubscriptionID.annual});
    final products = await service.loadProducts({ProductID.credits});
    pending.complete(
      ProductDetailsResponse(
        productDetails: [_buildProduct(SubscriptionID.annual)],
        notFoundIDs: [],
      ),
    );
    final subscriptions = await first;

    expect(products.single.id, ProductID.credits);
    expect(subscriptions.single.id, SubscriptionID.annual);
  });

  group('IAPPurchaseManager', () {
    test('initialize forwards purchase stream updates', () async {
      final completer = Completer<List<PurchaseDetails>>();
      final manager = IAPPurchaseManager();
      manager.initialize((purchases) {
        if (!completer.isCompleted) {
          completer.complete(purchases);
        }
      });

      final purchase = _buildPurchase(
        productId: 'sub.annual',
        verificationData: 'token_123',
        purchaseId: 'purchase_1',
      );
      fakePlatform.addPurchaseUpdate([purchase]);

      final purchases = await completer.future.timeout(
        const Duration(seconds: 1),
      );
      expect(purchases.length, 1);
      expect(purchases.first.productID, 'sub.annual');
    });

    test('initialize contains purchase stream errors', () async {
      final manager = IAPPurchaseManager();
      manager.initialize((_) {});

      expect(
        () => fakePlatform.addPurchaseError(StateError('stream failed')),
        returnsNormally,
      );
      await Future<void>.delayed(Duration.zero);
    });

    test('initialize tolerates purchase stream closure', () async {
      final manager = IAPPurchaseManager();
      manager.initialize((_) {});

      await fakePlatform.dispose();
      await Future<void>.delayed(Duration.zero);
    });

    test(
      'initialize does not complete pending purchases before sync',
      () async {
        final manager = IAPPurchaseManager();
        manager.initialize((_) {});

        fakePlatform.isAvailableResult = true;
        await IAPCore().initialize();

        final purchase = _buildPurchase(
          productId: 'sub.annual',
          verificationData: 'token_pending',
          purchaseId: 'purchase_pending',
          pendingCompletePurchase: true,
        );

        fakePlatform.addPurchaseUpdate([purchase]);

        await Future<void>.delayed(const Duration(milliseconds: 10));

        expect(fakePlatform.completedPurchase, isNull);
      },
    );

    test('initialize does not complete pending failed purchases', () async {
      final manager = IAPPurchaseManager();
      manager.initialize((_) {});

      fakePlatform.isAvailableResult = true;
      await IAPCore().initialize();

      final purchase = _buildPurchase(
        productId: 'sub.annual',
        verificationData: 'token_failed',
        purchaseId: 'purchase_failed',
        status: PurchaseStatus.error,
        pendingCompletePurchase: true,
        error: IAPError(
          source: 'test',
          code: 'purchase_error',
          message: 'BillingResponse.userCanceled',
        ),
      );

      fakePlatform.addPurchaseUpdate([purchase]);

      await Future<void>.delayed(const Duration(milliseconds: 10));

      expect(fakePlatform.completedPurchase, isNull);
    });

    test('purchaseSubscription throws when service unavailable', () async {
      IAPCore().resetForTests();
      IAPCore().isAvailable = false;

      await expectLater(
        IAPPurchaseManager().purchaseSubscription('sub.annual', 'user', []),
        throwsA(isA<Exception>()),
      );
    });

    test('purchaseSubscription throws when product is missing', () async {
      fakePlatform.isAvailableResult = true;
      await IAPCore().initialize();

      await expectLater(
        IAPPurchaseManager().purchaseSubscription('missing.sub', 'user', [
          _buildProduct('other.sub'),
        ]),
        throwsA(isA<Exception>()),
      );

      expect(fakePlatform.nonConsumablePurchases, isEmpty);
    });

    test('purchaseSubscription triggers non-consumable purchase', () async {
      fakePlatform.isAvailableResult = true;
      await IAPCore().initialize();

      await IAPPurchaseManager().purchaseSubscription('sub.annual', 'user', [
        _buildProduct('sub.annual'),
      ]);

      expect(fakePlatform.nonConsumablePurchases.length, 1);
      expect(
        fakePlatform.nonConsumablePurchases.first.productDetails.id,
        'sub.annual',
      );
      expect(
        fakePlatform.nonConsumablePurchases.first.applicationUserName,
        'user',
      );
    });

    test('purchaseProduct routes to consumable or non-consumable', () async {
      fakePlatform.isAvailableResult = true;
      await IAPCore().initialize();

      final products = [
        _buildProduct(ProductID.credits),
        _buildProduct(ProductID.premiumPack),
      ];

      await IAPPurchaseManager().purchaseProduct(
        ProductID.credits,
        'user',
        true,
        products,
      );
      await IAPPurchaseManager().purchaseProduct(
        ProductID.premiumPack,
        'user',
        false,
        products,
      );

      expect(fakePlatform.consumablePurchases.length, 1);
      expect(fakePlatform.consumableAutoConsumeValues, [false]);
      expect(fakePlatform.nonConsumablePurchases.length, 1);
      expect(
        fakePlatform.consumablePurchases.first.productDetails.id,
        ProductID.credits,
      );
      expect(
        fakePlatform.consumablePurchases.first.applicationUserName,
        'user',
      );
      expect(
        fakePlatform.nonConsumablePurchases.first.productDetails.id,
        ProductID.premiumPack,
      );
      expect(
        fakePlatform.nonConsumablePurchases.first.applicationUserName,
        'user',
      );
    });

    test('purchaseProduct throws when service unavailable', () async {
      IAPCore().resetForTests();
      IAPCore().isAvailable = false;

      await expectLater(
        IAPPurchaseManager().purchaseProduct(ProductID.credits, 'user', true, [
          _buildProduct(ProductID.credits),
        ]),
        throwsA(isA<Exception>()),
      );

      expect(fakePlatform.consumablePurchases, isEmpty);
      expect(fakePlatform.nonConsumablePurchases, isEmpty);
    });

    test('purchaseProduct throws when product is missing', () async {
      fakePlatform.isAvailableResult = true;
      await IAPCore().initialize();

      await expectLater(
        IAPPurchaseManager().purchaseProduct('missing', 'user', false, [
          _buildProduct('other'),
        ]),
        throwsA(isA<Exception>()),
      );
    });

    test('completePurchase forwards to platform', () async {
      fakePlatform.isAvailableResult = true;
      await IAPCore().initialize();

      final purchase = _buildPurchase(
        productId: 'sub.annual',
        verificationData: 'token_456',
        purchaseId: 'purchase_2',
      );

      await IAPPurchaseManager().completePurchase(purchase);

      expect(fakePlatform.completedPurchase, purchase);
    });

    test('restorePurchases passes application user name', () async {
      fakePlatform.isAvailableResult = true;
      await IAPCore().initialize();

      await IAPPurchaseManager().restorePurchases('user_123');

      expect(fakePlatform.restoredUserId, 'user_123');
    });

    test('restorePurchases syncs the Apple store on iOS', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      fakePlatform.isAvailableResult = true;

      await IAPCore().initialize();
      await IAPPurchaseManager().restorePurchases('user_123');

      expect(fakeAppleStoreKit2Client.enableCallCount, 1);
      expect(fakeAppleStoreKit2Client.syncCallCount, 1);
      expect(fakePlatform.restoredUserId, 'user_123');
    });

    test('restorePurchases rethrows platform failures', () async {
      fakePlatform.isAvailableResult = true;
      fakePlatform.restoreError = StateError('restore failed');
      await IAPCore().initialize();

      await expectLater(
        IAPPurchaseManager().restorePurchases('user_123'),
        throwsA(isA<StateError>()),
      );

      expect(fakePlatform.restoredUserId, isNull);
    });
  });

  group('IAPService', () {
    test(
      'initialize wires purchase updates and manages active purchases',
      () async {
        fakePlatform.isAvailableResult = true;

        final service = IAPService();
        final initialized = await service.initialize();

        expect(initialized, isTrue);

        final subscription = _buildPurchase(
          productId: SubscriptionID.monthly,
          verificationData: 'token_sub',
          purchaseId: 'purchase_sub',
        );
        final credits = _buildPurchase(
          productId: ProductID.credits,
          verificationData: 'token_credits',
          purchaseId: 'purchase_credits',
        );
        fakePlatform.addPurchaseUpdate([subscription, credits]);
        await Future<void>.delayed(Duration.zero);

        expect(service.activePurchases.length, 2);
        expect(service.getOneTimePurchases().length, 1);

        service.clearProcessedConsumables();
        expect(service.activePurchases.length, 1);
        expect(service.activePurchases.first.productID, SubscriptionID.monthly);

        service.reset();
        expect(service.activePurchases, isEmpty);
      },
    );

    test('reset keeps subscription update callbacks active', () async {
      fakePlatform.isAvailableResult = true;

      final service = IAPService();
      await service.initialize();

      var callbackCount = 0;
      service.setOnSubscriptionsUpdatedCallback(() {
        callbackCount += 1;
      });

      service.reset();

      final purchase = _buildPurchase(
        productId: SubscriptionID.monthly,
        verificationData: 'token_after_reset',
        purchaseId: 'purchase_after_reset',
      );

      fakePlatform.addPurchaseUpdate([purchase]);
      await Future<void>.delayed(const Duration(milliseconds: 600));

      expect(callbackCount, 1);
    });

    test('purchase and restore reset sync flag and forward to store', () async {
      fakePlatform.isAvailableResult = true;

      final service = IAPService();
      await service.initialize();

      fakePlatform.nextResponse = ProductDetailsResponse(
        productDetails: [
          _buildProduct(SubscriptionID.annual),
          _buildProduct(ProductID.credits),
        ],
        notFoundIDs: const [],
      );
      await service.loadProducts({SubscriptionID.annual, ProductID.credits});

      final purchase = _buildPurchase(
        productId: SubscriptionID.annual,
        verificationData: 'token_sync',
        purchaseId: 'purchase_sync',
      );
      fakePlatform.addPurchaseUpdate([purchase]);
      await Future<void>.delayed(Duration.zero);

      expect(service.hasActiveSubscriptionsSynced, isTrue);

      await service.purchaseSubscription(SubscriptionID.annual, 'user_1');
      expect(service.hasActiveSubscriptionsSynced, isFalse);
      expect(fakePlatform.nonConsumablePurchases.length, 1);

      await service.purchaseProduct(ProductID.credits, 'user_1', true);
      expect(fakePlatform.consumablePurchases.length, 1);
      expect(fakePlatform.consumableAutoConsumeValues, [false]);

      await service.restorePurchases('user_1');
      expect(fakePlatform.restoredUserId, 'user_1');
    });

    test(
      'custom product configuration drives purchase waiting and cleanup',
      () async {
        fakePlatform.isAvailableResult = true;

        final service = IAPService();
        expect(service.isInitialized, isFalse);

        final initialized = await service.initialize();

        expect(initialized, isTrue);
        expect(service.isInitialized, isTrue);

        service.setConsumableProductIds([' custom_credits ', '']);
        service.setSubscriptionProductIds(['custom_subscription']);
        // A different account signs in before the catalog can be reloaded.
        final previousGeneration = service.accountGeneration;
        service.reset();
        expect(service.accountGeneration, previousGeneration + 1);
        expect(service.activePurchases, isEmpty);

        final nextPurchase = service.waitForNextPurchaseUpdate(
          productId: 'custom_credits',
          timeout: const Duration(seconds: 1),
        );
        final credits = _buildPurchase(
          productId: 'custom_credits',
          verificationData: 'token_custom_credits',
          purchaseId: 'purchase_custom_credits',
        );
        final subscription = _buildPurchase(
          productId: 'custom_subscription',
          verificationData: 'token_custom_subscription',
          purchaseId: 'purchase_custom_subscription',
        );

        fakePlatform.addPurchaseUpdate([credits, subscription]);

        expect(await nextPurchase, credits);
        expect(service.getOneTimePurchases(), [credits]);

        service.clearProcessedConsumables();

        expect(service.activePurchases, [subscription]);
        service.setConsumableProductIds([ProductID.credits]);
        service.setSubscriptionProductIds([
          SubscriptionID.monthly,
          SubscriptionID.annual,
        ]);
      },
    );

    test(
      'Apple completion cannot consume or acknowledge Android purchases',
      () async {
        fakePlatform.isAvailableResult = true;

        final service = IAPService();
        await service.initialize();

        final syncedPurchase = _buildPurchase(
          productId: ProductID.credits,
          verificationData: 'token_synced',
          purchaseId: 'purchase_synced',
          pendingCompletePurchase: true,
        );
        final unsyncedPurchase = _buildPurchase(
          productId: ProductID.credits,
          verificationData: 'token_unsynced',
          purchaseId: 'purchase_unsynced',
          pendingCompletePurchase: true,
        );

        fakePlatform.addPurchaseUpdate([syncedPurchase, unsyncedPurchase]);
        await Future<void>.delayed(Duration.zero);

        await service.completeSyncedPurchases(
          appleTransactionIds: {'purchase_synced'},
        );

        expect(fakeAndroidAddition.consumedPurchases, isEmpty);
        expect(fakePlatform.completedPurchase, isNull);
        expect(syncedPurchase.pendingCompletePurchase, isTrue);
        expect(unsyncedPurchase.pendingCompletePurchase, isTrue);
      },
    );

    test(
      'an absent Apple completion reference leaves pending purchases alone',
      () async {
        fakePlatform.isAvailableResult = true;

        final service = IAPService();
        await service.initialize();

        final purchase = _buildPurchase(
          productId: ProductID.credits,
          verificationData: 'token_failed_consume',
          purchaseId: 'purchase_failed_consume',
          pendingCompletePurchase: true,
        );

        fakePlatform.addPurchaseUpdate([purchase]);
        await Future<void>.delayed(Duration.zero);

        await service.completeSyncedPurchases(
          appleTransactionIds: {'different_purchase'},
        );

        expect(fakeAndroidAddition.consumedPurchases, isEmpty);
        expect(purchase.pendingCompletePurchase, isTrue);
        expect(service.activePurchases, contains(purchase));
      },
    );
  });
}
