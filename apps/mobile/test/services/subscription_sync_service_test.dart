import 'package:flutter/foundation.dart'
    show TargetPlatform, debugDefaultTargetPlatformOverride;
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/services/attribution_service.dart';
import 'package:flutter_app/services/iap/apple_storekit2_client.dart';
import 'package:flutter_app/services/iap/apple_storekit2_transaction.dart';
import 'package:flutter_app/services/iap/iap_core.dart';
import 'package:flutter_app/services/iap/iap_purchase_tracker.dart';
import 'package:flutter_app/services/iap/purchase_not_completed.dart';
import 'package:flutter_app/services/iap_service.dart';
import 'package:flutter_app/services/subscription_sync_service.dart';
import 'package:in_app_purchase_android/billing_client_wrappers.dart';
import 'package:in_app_purchase_android/in_app_purchase_android.dart';
import 'package:in_app_purchase/in_app_purchase.dart';
import 'package:in_app_purchase_platform_interface/in_app_purchase_platform_interface.dart';
import 'package:mockito/mockito.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:plugin_platform_interface/plugin_platform_interface.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../support/consent.dart';
import '../blocs/auth/auth_bloc_test.mocks.dart' show MockApiClient;
import '../support/iap_fakes.dart';

class FakeInAppPurchasePlatform extends Fake
    with MockPlatformInterfaceMixin
    implements InAppPurchasePlatform {
  final List<PurchaseDetails> completedPurchases = [];
  bool available = true;

  @override
  Future<bool> isAvailable() async => available;

  @override
  Stream<List<PurchaseDetails>> get purchaseStream =>
      const Stream<List<PurchaseDetails>>.empty();

  @override
  Future<void> completePurchase(PurchaseDetails purchase) async {
    completedPurchases.add(purchase);
  }
}

class FakeAndroidPlatformAddition extends Fake
    implements InAppPurchaseAndroidPlatformAddition {
  final List<PurchaseDetails> consumedPurchases = [];

  @override
  Future<BillingResultWrapper> consumePurchase(PurchaseDetails purchase) async {
    consumedPurchases.add(purchase);
    return const BillingResultWrapper(responseCode: BillingResponse.ok);
  }
}

PurchaseDetails _buildPurchase({
  required String productId,
  required String verificationData,
  String localVerificationData = 'local',
  String? purchaseId,
  bool pendingCompletePurchase = false,
  PurchaseStatus status = PurchaseStatus.purchased,
}) {
  final purchase = PurchaseDetails(
    purchaseID: purchaseId,
    productID: productId,
    verificationData: PurchaseVerificationData(
      localVerificationData: localVerificationData,
      serverVerificationData: verificationData,
      source: 'test',
    ),
    transactionDate: DateTime.now().millisecondsSinceEpoch.toString(),
    status: status,
  );
  purchase.pendingCompletePurchase = pendingCompletePurchase;
  return purchase;
}

AppleStoreKit2Transaction _buildAppleTransaction({
  required String transactionId,
  required String originalTransactionId,
  required String productId,
  DateTime? purchaseDate,
  DateTime? expirationDate,
  String? appAccountToken,
}) {
  return AppleStoreKit2Transaction(
    transactionId: transactionId,
    originalTransactionId: originalTransactionId,
    productId: productId,
    purchaseDate: purchaseDate,
    expirationDate: expirationDate,
    appAccountToken: appAccountToken,
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late MockApiClient apiClient;
  late SubscriptionSyncService syncService;
  late IAPPurchaseTracker tracker;
  late FakeAppleStoreKit2Client fakeAppleStoreKit2Client;
  InAppPurchasePlatform? originalPlatform;
  InAppPurchasePlatformAddition? originalPlatformAddition;
  late FakeInAppPurchasePlatform fakePlatform;
  late FakeAndroidPlatformAddition fakeAndroidAddition;

  setUp(() async {
    try {
      originalPlatform = InAppPurchasePlatform.instance;
    } catch (_) {
      originalPlatform = null;
    }
    originalPlatformAddition = InAppPurchasePlatformAddition.instance;

    fakePlatform = FakeInAppPurchasePlatform();
    fakeAndroidAddition = FakeAndroidPlatformAddition();
    fakeAppleStoreKit2Client = FakeAppleStoreKit2Client();
    AppleStoreKit2Client.setInstance(fakeAppleStoreKit2Client);
    SharedPreferences.setMockInitialValues({});
    await AttributionService().resetForTesting();

    debugDefaultTargetPlatformOverride = TargetPlatform.linux;
    InAppPurchasePlatform.instance = fakePlatform;
    InAppPurchasePlatformAddition.instance = fakeAndroidAddition;
    InAppPurchase.instance;
    debugDefaultTargetPlatformOverride = TargetPlatform.android;

    IAPCore().resetForTests();
    IAPService().reset();

    apiClient = MockApiClient();
    syncService = SubscriptionSyncService.test(
      apiClient: apiClient,
      iapService: IAPService(),
      appleStoreKit2Client: fakeAppleStoreKit2Client,
    );
    tracker = IAPPurchaseTracker();
    tracker.reset();
    tracker.activePurchases.clear();

    PackageInfo.setMockInitialValues(
      appName: 'Test App',
      packageName: 'com.example.android',
      version: '1.0.0',
      buildNumber: '1',
      buildSignature: 'signature',
    );
  });

  tearDown(() async {
    tracker.reset();
    tracker.activePurchases.clear();
    await AttributionService().resetForTesting();
    IAPService().reset();
    IAPCore().resetForTests();
    AppleStoreKit2Client.resetInstance();
    debugDefaultTargetPlatformOverride = null;
    if (originalPlatform != null) {
      InAppPurchasePlatform.instance = originalPlatform!;
    }
    InAppPurchasePlatformAddition.instance = originalPlatformAddition;
  });

  group('purchases the server refuses or has processed', () {
    late List<Map<String, dynamic>> requests;
    late Map<String, dynamic> iapSync;

    AppleStoreKit2Transaction credits(String id) => _buildAppleTransaction(
      transactionId: id,
      originalTransactionId: id,
      productId: 'credits_pack',
    );

    setUp(() async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      requests = [];
      iapSync = {};
      when(
        apiClient.post(
          '/api/subscriptions/sync-iap-subscriptions/',
          data: anyNamed('data'),
        ),
      ).thenAnswer((invocation) async {
        requests.add(invocation.namedArguments[#data] as Map<String, dynamic>);
        return {'subscriptions': [], 'iapSync': iapSync};
      });
      await syncService.initialize();
    });

    Map<String, dynamic> failure(String id, String code) => {
      'provider': 'APPLE',
      'reference': id,
      'code': code,
    };

    Matcher reports(PurchaseNotCompleted expected) => throwsA(
      isA<PurchaseNotCompleted>().having(
        (e) => e.message,
        'message',
        expected.message,
      ),
    );

    test('finishes a purchase left over from an earlier run', () async {
      fakeAppleStoreKit2Client.unfinished = [credits('left_over')];
      iapSync = {
        'appleTransactionIds': ['left_over'],
      };

      await syncService.syncSubscriptions();

      expect(requests.single['appleProducts'], [
        {
          'transactionId': 'left_over',
          'originalTransactionId': 'left_over',
          'productId': 'credits_pack',
        },
      ]);
      expect(fakeAppleStoreKit2Client.finishedIds, ['left_over']);
    });

    test('keeps a purchase the server has not processed', () async {
      fakeAppleStoreKit2Client.unfinished = [credits('unprocessed')];
      iapSync = {
        'failures': [failure('unprocessed', 'RETRY')],
      };

      await syncService.syncSubscriptions();

      expect(fakeAppleStoreKit2Client.finishedIds, isEmpty);
    });

    test(
      'manual restore completes successful receipts and retries pending ones later',
      () async {
        fakeAppleStoreKit2Client.unfinished = [
          credits('processed'),
          credits('retry'),
        ];
        iapSync = {
          'appleTransactionIds': ['processed'],
          'failures': [
            {...failure('retry', 'VALIDATION_FAILED'), 'retryable': true},
          ],
        };

        await expectLater(
          syncService.syncSubscriptions(reportNotOwned: true),
          reports(const PurchaseNotCompleted.pending()),
        );
        expect(fakeAppleStoreKit2Client.finishedIds, ['processed']);

        fakeAppleStoreKit2Client.unfinished = [credits('retry')];
        iapSync = {
          'appleTransactionIds': ['retry'],
        };
        await syncService.syncSubscriptions(reportNotOwned: true);
        expect(fakeAppleStoreKit2Client.finishedIds, ['processed', 'retry']);
      },
    );

    test('finishes a void purchase, or it would return forever', () async {
      fakeAppleStoreKit2Client.unfinished = [credits('refunded')];
      iapSync = {
        'failures': [failure('refunded', 'INVALID')],
      };

      await syncService.syncSubscriptions();

      expect(fakeAppleStoreKit2Client.finishedIds, ['refunded']);
    });

    test('never finishes a purchase of another account', () async {
      fakeAppleStoreKit2Client.unfinished = [credits('foreign')];
      iapSync = {
        'failures': [failure('foreign', 'NOT_OWNED')],
      };

      // In the background this is nobody's business.
      await syncService.syncSubscriptions();
      expect(fakeAppleStoreKit2Client.finishedIds, isEmpty);

      await expectLater(
        syncService.syncSubscriptions(reportNotOwned: true),
        reports(const PurchaseNotCompleted.notOwned()),
      );
      await expectLater(
        syncService.syncPurchase(
          _buildPurchase(
            productId: 'credits_pack',
            verificationData: '',
            purchaseId: 'foreign',
          ),
          subscription: false,
        ),
        reports(const PurchaseNotCompleted.notOwned()),
      );
    });

    test('an unconfirmed purchase is pending, not successful', () async {
      fakeAppleStoreKit2Client.unfinished = [credits('new')];
      iapSync = {
        'failures': [failure('new', 'RETRY')],
      };

      await expectLater(
        syncService.syncPurchase(
          _buildPurchase(
            productId: 'credits_pack',
            verificationData: '',
            purchaseId: 'new',
          ),
          subscription: false,
        ),
        reports(const PurchaseNotCompleted.pending()),
      );
    });

    test('an old refunded purchase does not spoil a new one', () async {
      fakeAppleStoreKit2Client.unfinished = [credits('old'), credits('new')];
      iapSync = {
        'appleTransactionIds': ['new'],
        'failures': [failure('old', 'INVALID')],
      };

      await syncService.syncPurchase(
        _buildPurchase(
          productId: 'credits_pack',
          verificationData: '',
          purchaseId: 'new',
        ),
        subscription: false,
      );
    });

    test(
      'an old purchase cannot confirm a new receipt of the same SKU',
      () async {
        fakeAppleStoreKit2Client.unfinished = [credits('old'), credits('new')];
        final pending = _buildPurchase(
          productId: 'credits_pack',
          verificationData: '',
          purchaseId: 'new',
        );
        for (final evidence in [
          <String, dynamic>{},
          {
            'appleTransactionIds': ['old'],
          },
          {
            'appleTransactionIds': ['old'],
            'failures': [failure('new', 'VALIDATION_FAILED')],
          },
        ]) {
          iapSync = evidence;
          await expectLater(
            syncService.syncPurchase(pending, subscription: false),
            reports(const PurchaseNotCompleted.pending()),
          );
        }
        iapSync = {
          'appleTransactionIds': ['new'],
        };
        await syncService.syncPurchase(pending, subscription: false);
      },
    );

    test('runs one sync at a time', () async {
      await Future.wait([
        syncService.syncSubscriptions(),
        syncService.syncSubscriptions(),
      ]);
      expect(requests, hasLength(2));
    });

    test(
      'checks the checkout receipt independently of a large purchase history',
      () async {
        fakeAppleStoreKit2Client.transactions = List.generate(
          220,
          (index) => credits('history_$index'),
        );
        fakeAppleStoreKit2Client.unfinished = [credits('checkout')];
        iapSync = {
          'appleTransactionIds': ['checkout'],
        };

        await syncService.syncPurchase(
          _buildPurchase(
            productId: 'credits_pack',
            verificationData: '',
            purchaseId: 'checkout',
          ),
          subscription: false,
        );

        expect(requests.single['appleProducts'], [
          {'transactionId': 'checkout', 'productId': 'credits_pack'},
        ]);
        expect(fakeAppleStoreKit2Client.finishedIds, ['checkout']);
      },
    );

    test(
      'restores large histories in batches and finishes confirmed receipts before interruption',
      () async {
        fakeAppleStoreKit2Client.transactions = List.generate(
          52,
          (index) => credits('history_$index'),
        );
        fakeAppleStoreKit2Client.unfinished = [credits('unfinished')];
        final batches = <List<String>>[];
        var firstRun = true;
        when(
          apiClient.post(
            '/api/subscriptions/sync-iap-subscriptions/',
            data: anyNamed('data'),
          ),
        ).thenAnswer((invocation) async {
          final data = invocation.namedArguments[#data] as Map<String, dynamic>;
          final ids = (data['appleProducts'] as List)
              .map((receipt) => receipt['transactionId'] as String)
              .toList();
          batches.add(ids);
          if (firstRun && batches.length == 2) throw StateError('offline');
          return {
            'subscriptions': [],
            'iapSync': {'appleTransactionIds': ids},
          };
        });

        await expectLater(syncService.syncSubscriptions(), throwsStateError);
        expect(batches.map((batch) => batch.length), [25, 25]);
        expect(batches.first.first, 'unfinished');
        expect(fakeAppleStoreKit2Client.finishedIds, ['unfinished']);

        firstRun = false;
        fakeAppleStoreKit2Client.unfinished = [];
        batches.clear();
        await syncService.syncSubscriptions();
        expect(batches.map((batch) => batch.length), [25, 25, 2]);
        expect(
          batches.expand((batch) => batch).toSet(),
          List.generate(52, (index) => 'history_$index').toSet(),
        );
      },
    );
  });

  test('uses Android package name from PackageInfo for sync payload', () async {
    expect(syncService.isInitialized, isFalse);

    final purchase = _buildPurchase(
      productId: 'credits',
      verificationData: 'token_123',
      purchaseId: 'purchase_1',
    );
    tracker.handlePurchaseUpdates([purchase]);

    when(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).thenAnswer((invocation) async {
      final data = invocation.namedArguments[#data] as Map<String, dynamic>;
      final googleProducts = (data['googleProducts'] as List<dynamic>? ?? []);

      expect(googleProducts, isNotEmpty);
      expect(googleProducts.first['packageName'], 'com.example.android');
      expect(data['isFullSync'], isFalse);

      return {'subscriptions': []};
    });

    await syncService.initialize();
    expect(syncService.isInitialized, isTrue);
    await syncService.syncSubscriptions();

    verify(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).called(1);
  });

  test(
    'returns without backend sync when runtime IAP is unavailable',
    () async {
      fakePlatform.available = false;

      await syncService.initialize();
      final result = await syncService.syncSubscriptions();

      expect(result, isEmpty);
      verifyNever(
        apiClient.post(
          '/api/subscriptions/sync-iap-subscriptions/',
          data: anyNamed('data'),
        ),
      );
    },
  );

  test('includes current attribution payload in sync requests', () async {
    giveConsent();
    await AttributionService().captureUri(
      Uri.parse(
        'https://app.example.com/store?utm_source=google&utm_campaign=launch&gclid=gclid-1',
      ),
    );

    when(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).thenAnswer((invocation) async {
      final data = invocation.namedArguments[#data] as Map<String, dynamic>;

      expect(data['attribution'], isA<Map<String, dynamic>>());
      expect(data['attribution'], containsPair('utmSource', 'google'));
      expect(data['attribution'], containsPair('utmCampaign', 'launch'));
      expect(data['attribution'], containsPair('gclid', 'gclid-1'));

      return {'subscriptions': []};
    });

    await syncService.initialize();
    await syncService.syncSubscriptions();

    verify(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).called(1);
  });

  test('rethrows backend sync failures after logging them', () async {
    when(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).thenThrow(StateError('backend unavailable'));

    await syncService.initialize();

    await expectLater(
      syncService.syncSubscriptions(),
      throwsA(isA<StateError>()),
    );
  });

  test('routes configured subscription IDs into googleSubscriptions', () async {
    syncService.setSubscriptionProductIds(['sub.premium']);

    final purchase = _buildPurchase(
      productId: 'sub.premium',
      verificationData: 'token_456',
      purchaseId: 'purchase_2',
    );
    tracker.handlePurchaseUpdates([purchase]);

    when(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).thenAnswer((invocation) async {
      final data = invocation.namedArguments[#data] as Map<String, dynamic>;
      final googleSubscriptions =
          (data['googleSubscriptions'] as List<dynamic>? ?? []);
      final googleProducts = (data['googleProducts'] as List<dynamic>? ?? []);

      expect(googleSubscriptions, isNotEmpty);
      expect(googleSubscriptions.first['productId'], 'sub.premium');
      expect(googleProducts, isEmpty);
      expect(data['isFullSync'], isFalse);

      return {'subscriptions': []};
    });

    await syncService.initialize();
    await syncService.syncSubscriptions();

    verify(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).called(1);
  });

  test('routes restored Google purchases into subscription payloads', () async {
    syncService.setSubscriptionProductIds(['sub.premium']);

    final purchase = _buildPurchase(
      productId: 'sub.premium',
      verificationData: 'restored_token',
      purchaseId: 'purchase_restored',
      status: PurchaseStatus.restored,
    );
    tracker.handlePurchaseUpdates([purchase]);

    when(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).thenAnswer((invocation) async {
      final data = invocation.namedArguments[#data] as Map<String, dynamic>;
      final googleSubscriptions =
          (data['googleSubscriptions'] as List<dynamic>? ?? []);

      expect(googleSubscriptions, hasLength(1));
      expect(googleSubscriptions.first, {
        'purchaseToken': 'restored_token',
        'productId': 'sub.premium',
        'packageName': 'com.example.android',
      });

      return {'subscriptions': []};
    });

    await syncService.initialize();
    await syncService.syncSubscriptions();

    verify(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).called(1);
  });

  test(
    'does not issue a second Google completion after server delivery',
    () async {
      final purchase = _buildPurchase(
        productId: 'credits',
        verificationData: 'token_123',
        purchaseId: 'purchase_1',
        pendingCompletePurchase: true,
      );
      tracker.handlePurchaseUpdates([purchase]);

      when(
        apiClient.post(
          '/api/subscriptions/sync-iap-subscriptions/',
          data: anyNamed('data'),
        ),
      ).thenAnswer(
        (_) async => {
          'subscriptions': [],
          'iapSync': {
            'googlePurchaseTokens': ['token_123'],
            'appleTransactionIds': [],
          },
        },
      );

      await syncService.initialize();
      await syncService.syncSubscriptions();

      expect(fakeAndroidAddition.consumedPurchases, isEmpty);
      expect(fakePlatform.completedPurchases, isEmpty);
    },
  );

  test('does not complete Android purchases skipped by backend sync', () async {
    final purchase = _buildPurchase(
      productId: 'credits',
      verificationData: 'token_123',
      purchaseId: 'purchase_1',
      pendingCompletePurchase: true,
    );
    tracker.handlePurchaseUpdates([purchase]);

    when(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).thenAnswer(
      (_) async => {
        'subscriptions': [],
        'iapSync': {'googlePurchaseTokens': [], 'appleTransactionIds': []},
      },
    );

    await syncService.initialize();
    await syncService.syncSubscriptions();

    expect(fakePlatform.completedPurchases, isEmpty);
    expect(fakeAndroidAddition.consumedPurchases, isEmpty);
    expect(purchase.pendingCompletePurchase, isTrue);
  });

  test('does not send full sync when cached purchases are empty', () async {
    when(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).thenAnswer((invocation) async {
      final data = invocation.namedArguments[#data] as Map<String, dynamic>;

      expect(data['isFullSync'], isFalse);
      expect(data['googleSubscriptions'], isNull);
      expect(data['googleProducts'], isNull);

      return {'subscriptions': []};
    });

    await syncService.initialize();
    await syncService.syncSubscriptions();

    verify(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).called(1);
  });

  test('uses StoreKit 2 transactions for Apple sync payloads', () async {
    debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
    syncService.setSubscriptionProductIds(['sub.premium']);
    fakeAppleStoreKit2Client.transactions = [
      _buildAppleTransaction(
        transactionId: 'sub_tx_old',
        originalTransactionId: 'orig_sub_1',
        productId: 'sub.premium',
        purchaseDate: DateTime(2024, 1, 1),
        expirationDate: DateTime(2024, 2, 1),
        appAccountToken: 'user_123',
      ),
      _buildAppleTransaction(
        transactionId: 'sub_tx_new',
        originalTransactionId: 'orig_sub_1',
        productId: 'sub.premium',
        purchaseDate: DateTime(2024, 2, 1),
        expirationDate: DateTime(2024, 3, 1),
        appAccountToken: 'user_123',
      ),
      _buildAppleTransaction(
        transactionId: 'product_tx_1',
        originalTransactionId: 'product_orig_1',
        productId: 'credits_pack',
        purchaseDate: DateTime(2024, 2, 1),
      ),
      _buildAppleTransaction(
        transactionId: '',
        originalTransactionId: 'ignored',
        productId: 'credits_pack',
      ),
    ];

    when(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).thenAnswer((invocation) async {
      final data = invocation.namedArguments[#data] as Map<String, dynamic>;
      final appleSubscriptions =
          (data['appleSubscriptions'] as List<dynamic>? ?? []);
      final appleProducts = (data['appleProducts'] as List<dynamic>? ?? []);

      expect(data['isFullSync'], isFalse);
      expect(appleSubscriptions, hasLength(1));
      expect(appleSubscriptions.first, {
        'transactionId': 'sub_tx_new',
        'originalTransactionId': 'orig_sub_1',
        'productId': 'sub.premium',
        'appAccountToken': 'user_123',
      });
      expect(appleProducts, hasLength(1));
      expect(appleProducts.first, {
        'transactionId': 'product_tx_1',
        'originalTransactionId': 'product_orig_1',
        'productId': 'credits_pack',
      });

      return {'subscriptions': []};
    });

    await syncService.initialize();
    await syncService.syncSubscriptions();

    verify(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).called(1);
  });

  test('never invents an appAccountToken that Apple did not sign', () async {
    debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
    syncService.setSubscriptionProductIds(['sub.premium']);
    fakeAppleStoreKit2Client.transactions = [
      _buildAppleTransaction(
        transactionId: 'sub_tx_1',
        originalTransactionId: '',
        productId: 'sub.premium',
        purchaseDate: DateTime(2024, 2, 1),
        expirationDate: DateTime(2024, 3, 1),
      ),
    ];

    when(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).thenAnswer((invocation) async {
      final data = invocation.namedArguments[#data] as Map<String, dynamic>;
      final appleSubscriptions =
          (data['appleSubscriptions'] as List<dynamic>? ?? []);

      expect(appleSubscriptions, hasLength(1));
      expect(appleSubscriptions.first, {
        'transactionId': 'sub_tx_1',
        'productId': 'sub.premium',
      });
      expect(appleSubscriptions.first, isNot(contains('appAccountToken')));

      return {'subscriptions': []};
    });

    await syncService.initialize();
    await syncService.syncSubscriptions();

    verify(
      apiClient.post(
        '/api/subscriptions/sync-iap-subscriptions/',
        data: anyNamed('data'),
      ),
    ).called(1);
  });

  test(
    'does not send Apple purchase arrays when StoreKit 2 has no transactions',
    () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      syncService.setSubscriptionProductIds(['sub.premium']);
      fakeAppleStoreKit2Client.transactions = [];

      when(
        apiClient.post(
          '/api/subscriptions/sync-iap-subscriptions/',
          data: anyNamed('data'),
        ),
      ).thenAnswer((invocation) async {
        final data = invocation.namedArguments[#data] as Map<String, dynamic>;

        expect(data['isFullSync'], isFalse);
        expect(data['appleSubscriptions'], isNull);
        expect(data['appleProducts'], isNull);

        return {'subscriptions': []};
      });

      await syncService.initialize();
      await syncService.syncSubscriptions();

      verify(
        apiClient.post(
          '/api/subscriptions/sync-iap-subscriptions/',
          data: anyNamed('data'),
        ),
      ).called(1);
    },
  );
}
