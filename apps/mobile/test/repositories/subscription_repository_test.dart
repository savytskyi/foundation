import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/models/subscription_model.dart';
import 'package:flutter_app/repositories/subscription_repository.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/iap/purchase_not_completed.dart';
import 'package:flutter_app/services/iap_service.dart';
import 'package:flutter_app/services/stripe_service.dart';
import 'package:flutter_stripe/flutter_stripe.dart' show BillingDetails;
import 'package:in_app_purchase/in_app_purchase.dart';
import 'package:in_app_purchase_platform_interface/in_app_purchase_platform_interface.dart';
import 'package:mockito/mockito.dart';

import '../blocs/auth/auth_bloc_test.mocks.dart' show MockApiClient;
import '../support/iap_fakes.dart';

class FakeApiClient extends ApiClient {
  FakeApiClient({required this.response})
    : super(baseUrl: 'https://example.com');

  final dynamic response;
  String? lastEndpoint;

  @override
  Future<dynamic> post(String endpoint, {Map<String, dynamic>? data}) async {
    lastEndpoint = endpoint;
    return response;
  }
}

class MockIAPService extends Mock implements IAPService {
  @override
  int get accountGeneration => 0;
  @override
  bool get isAvailable =>
      super.noSuchMethod(Invocation.getter(#isAvailable), returnValue: false)
          as bool;

  @override
  Future<bool> initialize() {
    return super.noSuchMethod(
          Invocation.method(#initialize, []),
          returnValue: Future<bool>.value(true),
        )
        as Future<bool>;
  }

  @override
  Future<List<ProductDetails>> loadProducts(Set<String> productIds) {
    return super.noSuchMethod(
          Invocation.method(#loadProducts, [productIds]),
          returnValue: Future<List<ProductDetails>>.value([]),
        )
        as Future<List<ProductDetails>>;
  }

  @override
  Future<PurchaseDetails?> purchaseSubscription(
    String productId,
    String userId, {
    String? attemptId,
    ProductDetails? displayedOffer,
  }) {
    return super.noSuchMethod(
          Invocation.method(
            #purchaseSubscription,
            [productId, userId],
            {#attemptId: attemptId, #displayedOffer: displayedOffer},
          ),
          returnValue: Future<PurchaseDetails?>.value(null),
        )
        as Future<PurchaseDetails?>;
  }

  @override
  Future<PurchaseDetails?> waitForNextPurchaseUpdate({
    String? productId,
    bool includeExisting = false,
    Duration timeout = const Duration(seconds: 20),
  }) {
    return super.noSuchMethod(
          Invocation.method(#waitForNextPurchaseUpdate, [], {
            #productId: productId,
            #includeExisting: includeExisting,
            #timeout: timeout,
          }),
          returnValue: Future<PurchaseDetails?>.value(
            buildPurchase(productId: productId ?? 'test_product'),
          ),
        )
        as Future<PurchaseDetails?>;
  }

  @override
  void setSubscriptionProductIds(Iterable<String> productIds) {
    super.noSuchMethod(
      Invocation.method(#setSubscriptionProductIds, [productIds]),
    );
  }

  @override
  Future<void> restorePurchases(String userId) {
    return super.noSuchMethod(
          Invocation.method(#restorePurchases, [userId]),
          returnValue: Future<void>.value(),
        )
        as Future<void>;
  }
}

class MockStripeService extends Mock implements StripeService {
  @override
  bool get isAvailable =>
      super.noSuchMethod(Invocation.getter(#isAvailable), returnValue: false)
          as bool;

  @override
  Future<StripePaymentResult> confirmPaymentIntent({
    required String clientSecret,
    required String paymentMethodId,
  }) {
    return super.noSuchMethod(
          Invocation.method(#confirmPaymentIntent, [], {
            #clientSecret: clientSecret,
            #paymentMethodId: paymentMethodId,
          }),
          returnValue: Future<StripePaymentResult>.value(
            StripePaymentResult(
              status: StripeResultStatus.error,
              error: 'Mock confirmPaymentIntent not stubbed',
            ),
          ),
        )
        as Future<StripePaymentResult>;
  }

  @override
  Future<bool> initialize(String publishableKey) {
    return super.noSuchMethod(
          Invocation.method(#initialize, [publishableKey]),
          returnValue: Future<bool>.value(true),
        )
        as Future<bool>;
  }

  @override
  Future<StripePaymentResult> confirmSetupIntent({
    required String clientSecret,
    BillingDetails? billingDetails,
  }) {
    return super.noSuchMethod(
          Invocation.method(#confirmSetupIntent, [], {
            #clientSecret: clientSecret,
            #billingDetails: billingDetails,
          }),
          returnValue: Future<StripePaymentResult>.value(
            StripePaymentResult(
              status: StripeResultStatus.error,
              error: 'Mock confirmSetupIntent not stubbed',
            ),
          ),
        )
        as Future<StripePaymentResult>;
  }
}

class FakeBuildContext implements BuildContext {
  @override
  bool get mounted => true;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class DisposedBuildContext implements BuildContext {
  @override
  bool get mounted => false;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Matcher _stripeSubscriptionRequestBody() {
  return isA<Map<String, dynamic>>()
      .having((data) => data['planId'], 'planId', 'plan_1')
      .having((data) => data['paymentMethodId'], 'paymentMethodId', 'pm_1')
      .having(
        (data) => data['requestId'],
        'requestId',
        isA<String>().having(
          (requestId) => requestId.length,
          'length',
          greaterThan(10),
        ),
      );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  final subscription = Subscription(
    id: 'sub_1',
    userId: 'user_1',
    planId: 'plan_1',
    planName: 'Basic',
    price: 9.99,
    status: SubscriptionStatus.active,
    provider: 'stripe',
    currentPeriodStart: DateTime(2023, 1, 1),
    currentPeriodEnd: DateTime(2023, 2, 1),
    createdAt: DateTime(2022, 12, 1),
  );

  final subscriptionJson = {
    'id': 'sub_1',
    'userId': 'user_1',
    'plan': {'id': 'plan_1', 'name': 'Basic'},
    'price': 9.99,
    'status': 'ACTIVE',
    'isEntitled': true,
    'provider': 'stripe',
    'currentPeriodStart': '2024-01-01T00:00:00.000Z',
    'currentPeriodEnd': '2024-02-01T00:00:00.000Z',
    'createdAt': '2023-12-01T00:00:00.000Z',
  };

  group('loadUserSubscriptionData', () {
    late MockApiClient apiClient;
    late FakeIAPService iapService;
    late FakeSubscriptionSyncService syncService;
    late SubscriptionRepository repository;

    setUp(() {
      apiClient = MockApiClient();
      when(apiClient.baseUrl).thenReturn('http://test');
      when(
        apiClient.get(
          '/api/subscriptions/user-subscriptions/?includeManageable=true',
        ),
      ).thenAnswer((_) async => [subscriptionJson]);
      when(
        apiClient.get('/api/subscriptions/plans/'),
      ).thenAnswer((_) async => []);
      when(
        apiClient.get('/api/payments/payment-methods/'),
      ).thenAnswer((_) async => []);
      iapService = FakeIAPService()..available = true;
      syncService = FakeSubscriptionSyncService()..syncResult = [subscription];
      repository = SubscriptionRepository(
        apiClient: apiClient,
        iapService: iapService,
        syncService: syncService,
      );
    });

    test('syncs the store, then shows what the server says', () async {
      final result = await repository.loadUserSubscriptionData(
        shouldSync: true,
      );

      expect(syncService.syncCallCount, 1);
      expect(result.syncResult, [subscription]);
      expect(result.subscriptions, hasLength(1));
      verify(
        apiClient.get(
          '/api/subscriptions/user-subscriptions/?includeManageable=true',
        ),
      ).called(2);
    });

    test('a store failure does not hide server subscriptions', () async {
      syncService.syncError = StateError('store unavailable');

      final result = await repository.loadUserSubscriptionData(
        shouldSync: true,
      );

      expect(result.subscriptions, hasLength(1));
      expect(result.syncResult, isEmpty);
    });

    test('does not sync unless asked', () async {
      await repository.loadUserSubscriptionData();
      expect(syncService.syncCallCount, 0);
    });

    test('does not sync without a store', () async {
      iapService.available = false;
      await repository.loadUserSubscriptionData(shouldSync: true);
      expect(syncService.syncCallCount, 0);
    });
  });

  test('createSetupIntent returns client secret from API', () async {
    final apiClient = FakeApiClient(response: {'clientSecret': 'seti_secret'});
    final repo = SubscriptionRepository(apiClient: apiClient);

    final result = await repo.createSetupIntent();

    expect(result, 'seti_secret');
    expect(apiClient.lastEndpoint, '/api/payments/create-setup-intent/');
  });

  test('createSetupIntent throws when client secret is missing', () async {
    final apiClient = FakeApiClient(response: {'clientSecret': null});
    final repo = SubscriptionRepository(apiClient: apiClient);

    expect(
      () => repo.createSetupIntent(),
      throwsA(
        isA<Exception>().having(
          (e) => e.toString(),
          'message',
          contains('Failed to create setup intent'),
        ),
      ),
    );
  });

  group('IAP purchase flow', () {
    late FakeIAPService iapService;
    late FakeSubscriptionSyncService syncService;
    late SubscriptionRepository repository;

    setUp(() {
      final apiClient = MockApiClient();
      when(apiClient.baseUrl).thenReturn('http://test');
      when(apiClient.get('/api/subscriptions/plans/')).thenAnswer(
        (_) async => [
          {
            'id': 'plan_iap',
            'name': 'IAP Plan',
            'priceCents': 999,
            'currency': 'USD',
            'interval': 'month',
            'appleProductId': 'sub.monthly',
            'googleProductId': 'sub.monthly',
          },
          {
            'id': 'plan_without_store_id',
            'name': 'No Store ID',
            'priceCents': 999,
            'currency': 'USD',
            'interval': 'month',
          },
        ],
      );
      iapService = FakeIAPService()..available = true;
      syncService = FakeSubscriptionSyncService();
      repository = SubscriptionRepository(
        apiClient: apiClient,
        iapService: iapService,
        syncService: syncService,
      );
    });

    Future<void> buy([String planId = 'plan_iap']) =>
        repository.createSubscription(
          userId: 'user_1',
          planId: planId,
          paymentMethodId: '',
          paymentMethodType: PaymentMethodType.iap,
        );

    Matcher failsWith(String text) => throwsA(
      isA<Exception>().having((e) => e.toString(), 'message', contains(text)),
    );

    test('waits for the store, then lets the server verify', () async {
      await buy();

      expect(iapService.lastPurchasedProductId, 'sub.monthly');
      expect(iapService.lastPurchasedUserId, 'user_1');
      expect(iapService.waitProductIds, ['sub.monthly']);
      expect(syncService.syncCallCount, 1);
      expect(syncService.lastPurchasedProductId, 'sub.monthly');
    });

    test('throws before purchasing when plan cannot be found', () async {
      await expectLater(buy('missing'), failsWith('Plan not found'));
      expect(iapService.purchaseProductCallCount, 0);
    });

    test('throws before purchasing without a store product id', () async {
      await expectLater(
        buy('plan_without_store_id'),
        failsWith('No IAP product ID found'),
      );
      expect(iapService.purchaseProductCallCount, 0);
    });

    test('does not sync after a cancellation and says so', () async {
      iapService.waitError = const PurchaseNotCompleted.canceled();

      await expectLater(
        buy(),
        throwsA(
          isA<PurchaseNotCompleted>().having(
            (e) => e.isCanceled,
            'isCanceled',
            isTrue,
          ),
        ),
      );
      expect(syncService.syncCallCount, 0);
    });

    test('keeps a refusal of the server recognisable', () async {
      syncService.syncError = const PurchaseNotCompleted.notOwned();

      await expectLater(buy(), throwsA(isA<PurchaseNotCompleted>()));
    });

    test('syncs what the store says is already owned', () async {
      // Without details, as Google reports it.
      iapService.purchaseProductError = PlatformException(
        code: 'item_already_owned',
        message: 'Item already owned',
      );

      await buy();

      expect(syncService.syncCallCount, 1);
      expect(syncService.lastPurchasedProductId, 'sub.monthly');
    });

    test('reports other store errors', () async {
      iapService.purchaseProductError = PlatformException(
        code: 'billing_unavailable',
        message: 'Billing unavailable',
      );

      await expectLater(buy(), failsWith('Billing unavailable'));
      expect(syncService.syncCallCount, 0);
    });

    test('restore reports purchases of another account', () async {
      await repository.restorePurchases('user_1');

      expect(iapService.lastRestoredUserId, 'user_1');
      expect(syncService.lastReportNotOwned, isTrue);
    });
  });

  group('SubscriptionRepository API calls', () {
    late MockApiClient mockApiClient;
    late MockStripeService mockStripeService;
    late SubscriptionRepository repository;
    final planJson = {
      'id': 'plan_1',
      'name': 'Basic',
      'description': 'Basic plan',
      'priceCents': 999,
      'currency': 'USD',
      'interval': 'month',
      'appleProductId': 'apple.basic',
      'googleProductId': 'google.basic',
    };

    setUp(() {
      mockApiClient = MockApiClient();
      mockStripeService = MockStripeService();
      when(mockApiClient.baseUrl).thenReturn('http://test');
      repository = SubscriptionRepository(
        apiClient: mockApiClient,
        stripeService: mockStripeService,
        stripePublishableKey: 'pk_fixture',
      );
    });

    tearDown(() {
      debugDefaultTargetPlatformOverride = null;
    });

    test(
      'initializePaymentServices configures store services and Stripe',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
        final mockIAPService = MockIAPService();
        final fakeSyncService = FakeSubscriptionSyncService();
        final productDetails = ProductDetails(
          id: 'apple.basic',
          title: 'Basic',
          description: 'Basic plan',
          price: r'$9.99',
          rawPrice: 9.99,
          currencyCode: 'USD',
        );
        when(mockIAPService.initialize()).thenAnswer((_) async => true);
        when(mockIAPService.isAvailable).thenReturn(true);
        when(
          mockIAPService.loadProducts({'apple.basic'}),
        ).thenAnswer((_) async => [productDetails]);
        when(mockStripeService.isAvailable).thenReturn(true);
        when(
          mockStripeService.initialize('pk_fixture'),
        ).thenAnswer((_) async => true);
        final initializingRepository = SubscriptionRepository(
          apiClient: mockApiClient,
          iapService: mockIAPService,
          stripeService: mockStripeService,
          stripePublishableKey: 'pk_fixture',
          syncService: fakeSyncService,
        );

        when(
          mockApiClient.get('/api/subscriptions/plans/'),
        ).thenAnswer((_) async => [planJson]);

        await initializingRepository.initializePaymentServices();
        final plans =
            (await initializingRepository.loadUserSubscriptionData()).plans;

        expect(fakeSyncService.initializeCallCount, 1);
        expect(fakeSyncService.subscriptionProductIds, {'apple.basic'});
        expect(initializingRepository.iapProducts, [productDetails]);
        expect(plans.single.iapProductDetails, same(productDetails));
        expect(plans.single.displayPrice, r'$9.99 / month');
        expect(
          (await initializingRepository.getSubscriptionPlans())
              .single
              .iapProductDetails,
          same(productDetails),
        );
        verify(mockIAPService.initialize()).called(1);
        verify(
          mockIAPService.setSubscriptionProductIds({'apple.basic'}),
        ).called(2);
        verify(mockIAPService.loadProducts({'apple.basic'})).called(2);
        verify(mockStripeService.initialize('pk_fixture')).called(1);
      },
    );

    test('syncSubscriptions syncs, then reloads from the server', () async {
      final syncService = FakeSubscriptionSyncService();
      when(
        mockApiClient.get(
          '/api/subscriptions/user-subscriptions/?includeManageable=true',
        ),
      ).thenAnswer((_) async => [subscriptionJson]);
      final syncingRepository = SubscriptionRepository(
        apiClient: mockApiClient,
        iapService: FakeIAPService()..available = true,
        syncService: syncService,
      );

      final result = await syncingRepository.syncSubscriptions();

      expect(result.single.id, 'sub_1');
      expect(syncService.syncCallCount, 1);
    });

    test('getSubscriptionDetails parses API response', () async {
      when(
        mockApiClient.get('/api/subscriptions/sub_1/'),
      ).thenAnswer((_) async => subscriptionJson);

      final result = await repository.getSubscriptionDetails('sub_1');

      expect(result.id, 'sub_1');
      expect(result.planName, 'Basic');
      verify(mockApiClient.get('/api/subscriptions/sub_1/')).called(1);
    });

    test('getSubscriptionDetails throws descriptive errors', () async {
      when(
        mockApiClient.get('/api/subscriptions/sub_1/'),
      ).thenThrow(Exception('details failed'));

      await expectLater(
        repository.getSubscriptionDetails('sub_1'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Failed to get subscription details'),
          ),
        ),
      );
    });

    test('getSubscriptionPlans returns parsed list', () async {
      when(
        mockApiClient.get('/api/subscriptions/plans/'),
      ).thenAnswer((_) async => [planJson]);

      final plans = await repository.getSubscriptionPlans();

      expect(plans.length, 1);
      expect(plans.first.id, 'plan_1');
      expect(plans.first.name, 'Basic');
    });

    test('getSubscriptionPlans rejects an answer that is not a list', () async {
      when(
        mockApiClient.get('/api/subscriptions/plans/'),
      ).thenAnswer((_) async => {'error': 'bad'});

      await expectLater(
        repository.getSubscriptionPlans(),
        throwsA(isA<Exception>()),
      );
    });

    test('getSubscriptionPlans throws on API error', () async {
      when(
        mockApiClient.get('/api/subscriptions/plans/'),
      ).thenThrow(Exception('boom'));

      expect(
        () => repository.getSubscriptionPlans(),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Failed to get subscription plans'),
          ),
        ),
      );
    });

    test('getUserSubscriptions returns parsed list', () async {
      when(
        mockApiClient.get(
          '/api/subscriptions/user-subscriptions/?includeManageable=true',
        ),
      ).thenAnswer((_) async => [subscriptionJson]);

      final subs = await repository.getUserSubscriptions();

      expect(subs.length, 1);
      expect(subs.first.id, 'sub_1');
    });

    test('getUserSubscriptions rejects an answer that is not a list', () async {
      when(
        mockApiClient.get(
          '/api/subscriptions/user-subscriptions/?includeManageable=true',
        ),
      ).thenAnswer((_) async => {'error': 'bad'});

      await expectLater(
        repository.getUserSubscriptions(),
        throwsA(isA<Exception>()),
      );
    });

    test('getUserSubscriptions throws on API error', () async {
      when(
        mockApiClient.get(
          '/api/subscriptions/user-subscriptions/?includeManageable=true',
        ),
      ).thenThrow(Exception('boom'));

      expect(
        () => repository.getUserSubscriptions(),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Failed to get user subscriptions'),
          ),
        ),
      );
    });

    test(
      'loadUserSubscriptionData reports subscription errors independently',
      () async {
        when(
          mockApiClient.get(
            '/api/subscriptions/user-subscriptions/?includeManageable=true',
          ),
        ).thenThrow(Exception('subscriptions unavailable'));
        when(
          mockApiClient.get('/api/subscriptions/plans/'),
        ).thenAnswer((_) async => [planJson]);
        when(
          mockApiClient.get('/api/payments/payment-methods/'),
        ).thenAnswer((_) async => []);
        final data = await repository.loadUserSubscriptionData();
        expect(
          data.errors[SubscriptionResource.subscriptions],
          contains('subscriptions unavailable'),
        );
        expect(data.plans, hasLength(1));
        expect(data.errors[SubscriptionResource.plans], isNull);
      },
    );

    test('cancelSubscription posts and parses response', () async {
      when(
        mockApiClient.post(
          '/api/subscriptions/cancel-subscription/',
          data: {'subscriptionId': 'sub_1'},
        ),
      ).thenAnswer((_) async => subscriptionJson);

      final result = await repository.cancelSubscription('sub_1');

      expect(result.status, SubscriptionStatus.active);
      verify(
        mockApiClient.post(
          '/api/subscriptions/cancel-subscription/',
          data: {'subscriptionId': 'sub_1'},
        ),
      ).called(1);
    });

    test('cancelSubscription throws on API error', () async {
      when(
        mockApiClient.post(
          '/api/subscriptions/cancel-subscription/',
          data: {'subscriptionId': 'sub_1'},
        ),
      ).thenThrow(Exception('boom'));

      expect(
        () => repository.cancelSubscription('sub_1'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Failed to cancel subscription'),
          ),
        ),
      );
    });

    test('createSubscription returns subscription on stripe success', () async {
      when(
        mockApiClient.post(
          '/api/subscriptions/create-stripe-subscription/',
          data: argThat(_stripeSubscriptionRequestBody(), named: 'data'),
        ),
      ).thenAnswer(
        (_) async => {
          'subscription': subscriptionJson,
          'paymentIntentClientSecret': '',
          'paymentIntentStatus': 'succeeded',
        },
      );

      await repository.createSubscription(
        userId: 'user_1',
        planId: 'plan_1',
        paymentMethodId: 'pm_1',
        paymentMethodType: PaymentMethodType.stripe,
      );

      verifyZeroInteractions(mockStripeService);
    });

    test(
      'createSubscription confirms stripe payment when client secret exists',
      () async {
        when(
          mockApiClient.post(
            '/api/subscriptions/create-stripe-subscription/',
            data: argThat(_stripeSubscriptionRequestBody(), named: 'data'),
          ),
        ).thenAnswer(
          (_) async => {
            'subscription': {...subscriptionJson, 'isEntitled': false},
            'paymentIntentClientSecret': 'cs_test_secret',
            'paymentIntentStatus': null,
          },
        );
        when(
          mockApiClient.get('/api/subscriptions/sub_1/'),
        ).thenAnswer((_) async => subscriptionJson);
        when(
          mockStripeService.confirmPaymentIntent(
            clientSecret: 'cs_test_secret',
            paymentMethodId: 'pm_1',
          ),
        ).thenAnswer(
          (_) async => StripePaymentResult(
            status: StripeResultStatus.success,
            paymentIntentId: 'pi_123',
          ),
        );

        await repository.createSubscription(
          userId: 'user_1',
          planId: 'plan_1',
          paymentMethodId: 'pm_1',
          paymentMethodType: PaymentMethodType.stripe,
        );

        verify(
          mockStripeService.confirmPaymentIntent(
            clientSecret: 'cs_test_secret',
            paymentMethodId: 'pm_1',
          ),
        ).called(1);
        verify(mockApiClient.get('/api/subscriptions/sub_1/')).called(1);
      },
    );

    test(
      'createSubscription skips stripe confirmation when payment already succeeded',
      () async {
        when(
          mockApiClient.post(
            '/api/subscriptions/create-stripe-subscription/',
            data: argThat(_stripeSubscriptionRequestBody(), named: 'data'),
          ),
        ).thenAnswer(
          (_) async => {
            'subscription': subscriptionJson,
            'paymentIntentClientSecret': 'pi_secret_123',
            'paymentIntentStatus': 'succeeded',
          },
        );

        await repository.createSubscription(
          userId: 'user_1',
          planId: 'plan_1',
          paymentMethodId: 'pm_1',
          paymentMethodType: PaymentMethodType.stripe,
        );

        verifyZeroInteractions(mockStripeService);
      },
    );

    test('createSubscription throws when payment method is required', () async {
      when(
        mockApiClient.post(
          '/api/subscriptions/create-stripe-subscription/',
          data: argThat(_stripeSubscriptionRequestBody(), named: 'data'),
        ),
      ).thenAnswer(
        (_) async => {
          'subscription': subscriptionJson,
          'paymentIntentClientSecret': '',
          'paymentIntentStatus': 'requires_payment_method',
        },
      );

      expect(
        () => repository.createSubscription(
          userId: 'user_1',
          planId: 'plan_1',
          paymentMethodId: 'pm_1',
          paymentMethodType: PaymentMethodType.stripe,
        ),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Payment method failed'),
          ),
        ),
      );
      verifyZeroInteractions(mockStripeService);
    });

    test(
      'createSubscription fails before IAP purchase when IAP is unavailable',
      () async {
        final mockIAPService = MockIAPService();
        when(mockIAPService.isAvailable).thenReturn(false);
        final iapRepository = SubscriptionRepository(
          apiClient: mockApiClient,
          iapService: mockIAPService,
        );

        await expectLater(
          iapRepository.createSubscription(
            userId: 'user_1',
            planId: 'plan_iap',
            paymentMethodId: '',
            paymentMethodType: PaymentMethodType.iap,
          ),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('In-app purchases are not available'),
            ),
          ),
        );
        verifyNever(
          mockIAPService.purchaseSubscription('sub.monthly', 'user_1'),
        );
      },
    );

    test('createSubscription throws when stripe confirmation fails', () async {
      when(
        mockApiClient.post(
          '/api/subscriptions/create-stripe-subscription/',
          data: argThat(_stripeSubscriptionRequestBody(), named: 'data'),
        ),
      ).thenAnswer(
        (_) async => {
          'subscription': subscriptionJson,
          'paymentIntentClientSecret': 'cs_test_secret',
          'paymentIntentStatus': null,
        },
      );
      when(
        mockStripeService.confirmPaymentIntent(
          clientSecret: 'cs_test_secret',
          paymentMethodId: 'pm_1',
        ),
      ).thenAnswer(
        (_) async => StripePaymentResult(
          status: StripeResultStatus.error,
          error: '3DS failed',
        ),
      );

      expect(
        () => repository.createSubscription(
          userId: 'user_1',
          planId: 'plan_1',
          paymentMethodId: 'pm_1',
          paymentMethodType: PaymentMethodType.stripe,
        ),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('3DS failed'),
          ),
        ),
      );
    });

    test('getUserPaymentMethods parses list response', () async {
      when(mockApiClient.get('/api/payments/payment-methods/')).thenAnswer(
        (_) async => [
          {
            'id': 'pm_1',
            'userId': 'user_1',
            'brand': 'visa',
            'last4': '4242',
            'expMonth': '12',
            'expYear': '2030',
            'isDefault': true,
            'type': 'card',
            'stripePaymentMethodId': 'stripe_pm_1',
          },
        ],
      );

      final result = await repository.getUserPaymentMethods('user_1');

      expect(result.length, 1);
      expect(result.first.id, 'pm_1');
      expect(result.first.isDefault, isTrue);
    });

    test(
      'getUserPaymentMethods rejects an answer that is not a list',
      () async {
        when(
          mockApiClient.get('/api/payments/payment-methods/'),
        ).thenAnswer((_) async => {'error': 'bad'});

        await expectLater(
          repository.getUserPaymentMethods('user_1'),
          throwsA(isA<Exception>()),
        );
      },
    );

    test('getUserPaymentMethods throws on API error', () async {
      when(
        mockApiClient.get('/api/payments/payment-methods/'),
      ).thenThrow(Exception('boom'));

      expect(
        () => repository.getUserPaymentMethods('user_1'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Failed to get payment methods'),
          ),
        ),
      );
    });

    test('addPaymentMethod posts and parses response', () async {
      when(
        mockApiClient.post(
          '/api/payments/add-payment-method/',
          data: {'paymentMethodId': 'pm_1', 'makeDefault': true},
        ),
      ).thenAnswer(
        (_) async => {
          'id': 'pm_1',
          'userId': 'user_1',
          'brand': 'visa',
          'last4': '4242',
          'expMonth': '12',
          'expYear': '2030',
          'isDefault': true,
          'type': 'card',
        },
      );

      final result = await repository.addPaymentMethod(
        userId: 'user_1',
        paymentMethodId: 'pm_1',
        isDefault: true,
      );

      expect(result.id, 'pm_1');
      expect(result.isDefault, isTrue);
    });

    test(
      'addPaymentMethodWithUI confirms setup intent before storing card',
      () async {
        when(mockStripeService.isAvailable).thenReturn(true);
        when(
          mockStripeService.initialize('pk_fixture'),
        ).thenAnswer((_) async => true);
        when(
          mockApiClient.post('/api/payments/create-setup-intent/'),
        ).thenAnswer((_) async => {'clientSecret': 'seti_secret'});
        when(
          mockStripeService.confirmSetupIntent(
            clientSecret: 'seti_secret',
            billingDetails: anyNamed('billingDetails'),
          ),
        ).thenAnswer(
          (_) async => StripePaymentResult(
            status: StripeResultStatus.success,
            paymentMethodId: 'pm_from_setup',
          ),
        );
        var attachments = 0;
        when(
          mockApiClient.post(
            '/api/payments/add-payment-method/',
            data: {'paymentMethodId': 'pm_from_setup', 'makeDefault': true},
          ),
        ).thenAnswer((_) async {
          if (++attachments == 1) throw const ApiException.network();
          return {
            'id': 'pm_1',
            'userId': 'user_1',
            'brand': 'visa',
            'last4': '4242',
            'expMonth': '12',
            'expYear': '2030',
            'isDefault': true,
            'type': 'card',
          };
        });

        await expectLater(
          repository.addPaymentMethodWithUI(userId: 'user_1', isDefault: true),
          throwsA(isA<ApiException>()),
        );
        final result = await repository.addPaymentMethodWithUI(
          userId: 'user_1',
          isDefault: true,
        );

        expect(attachments, 2);
        expect(result.id, 'pm_1');
        expect(result.isDefault, isTrue);
        verify(mockStripeService.initialize('pk_fixture')).called(1);
        verify(
          mockApiClient.post('/api/payments/create-setup-intent/'),
        ).called(1);
        verify(
          mockStripeService.confirmSetupIntent(
            clientSecret: 'seti_secret',
            billingDetails: anyNamed('billingDetails'),
          ),
        ).called(1);
      },
    );

    test(
      'addPaymentMethodWithUI stops when Stripe cannot initialize',
      () async {
        when(mockStripeService.isAvailable).thenReturn(true);
        when(
          mockStripeService.initialize('pk_fixture'),
        ).thenAnswer((_) async => false);

        await expectLater(
          repository.addPaymentMethodWithUI(userId: 'user_1'),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Stripe could not be initialized'),
            ),
          ),
        );
        verifyNever(mockApiClient.post('/api/payments/create-setup-intent/'));
      },
    );

    test(
      'addPaymentMethodWithUI stops when Stripe returns no payment method id',
      () async {
        when(mockStripeService.isAvailable).thenReturn(true);
        when(
          mockStripeService.initialize('pk_fixture'),
        ).thenAnswer((_) async => true);
        when(
          mockApiClient.post('/api/payments/create-setup-intent/'),
        ).thenAnswer((_) async => {'clientSecret': 'seti_secret'});
        when(
          mockStripeService.confirmSetupIntent(
            clientSecret: 'seti_secret',
            billingDetails: anyNamed('billingDetails'),
          ),
        ).thenAnswer(
          (_) async => StripePaymentResult(status: StripeResultStatus.success),
        );

        await expectLater(
          repository.addPaymentMethodWithUI(userId: 'user_1'),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Stripe did not return a payment method'),
            ),
          ),
        );
        verifyNever(
          mockApiClient.post(
            '/api/payments/add-payment-method/',
            data: anyNamed('data'),
          ),
        );
      },
    );

    test('addPaymentMethod throws on API error', () async {
      when(
        mockApiClient.post(
          '/api/payments/add-payment-method/',
          data: anyNamed('data'),
        ),
      ).thenThrow(Exception('boom'));

      expect(
        () => repository.addPaymentMethod(
          userId: 'user_1',
          paymentMethodId: 'pm_1',
        ),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Failed to add payment method'),
          ),
        ),
      );
    });

    test('addPaymentMethodWithUI stops when Stripe is unavailable', () async {
      when(mockStripeService.isAvailable).thenReturn(false);

      await expectLater(
        repository.addPaymentMethodWithUI(userId: 'user_1'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Stripe is not available'),
          ),
        ),
      );
      verifyNever(mockStripeService.initialize('pk_fixture'));
    });

    test('addPaymentMethodWithUI reports Stripe setup failures', () async {
      when(mockStripeService.isAvailable).thenReturn(true);
      when(
        mockStripeService.initialize('pk_fixture'),
      ).thenAnswer((_) async => true);
      when(
        mockApiClient.post('/api/payments/create-setup-intent/'),
      ).thenAnswer((_) async => {'clientSecret': 'seti_secret'});
      when(
        mockStripeService.confirmSetupIntent(
          clientSecret: 'seti_secret',
          billingDetails: anyNamed('billingDetails'),
        ),
      ).thenAnswer(
        (_) async => StripePaymentResult(
          status: StripeResultStatus.error,
          error: 'user canceled',
        ),
      );

      await expectLater(
        repository.addPaymentMethodWithUI(userId: 'user_1'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('user canceled'),
          ),
        ),
      );
      verifyNever(
        mockApiClient.post(
          '/api/payments/add-payment-method/',
          data: anyNamed('data'),
        ),
      );
    });

    test('setDefaultPaymentMethod posts endpoint', () async {
      when(
        mockApiClient.post('/api/payments/payment-methods/pm_1/set-default'),
      ).thenAnswer((_) async => null);

      await repository.setDefaultPaymentMethod('pm_1');

      verify(
        mockApiClient.post('/api/payments/payment-methods/pm_1/set-default'),
      ).called(1);
    });

    test('setDefaultPaymentMethod throws on API error', () async {
      when(
        mockApiClient.post('/api/payments/payment-methods/pm_1/set-default'),
      ).thenThrow(Exception('boom'));

      expect(
        () => repository.setDefaultPaymentMethod('pm_1'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Failed to set default payment method'),
          ),
        ),
      );
    });

    test('removePaymentMethod deletes endpoint', () async {
      when(
        mockApiClient.delete('/api/payments/payment-methods/pm_1/'),
      ).thenAnswer((_) async => null);

      await repository.removePaymentMethod('pm_1');

      verify(
        mockApiClient.delete('/api/payments/payment-methods/pm_1/'),
      ).called(1);
    });

    test('removePaymentMethod throws on API error', () async {
      when(
        mockApiClient.delete('/api/payments/payment-methods/pm_1/'),
      ).thenThrow(Exception('boom'));

      expect(
        () => repository.removePaymentMethod('pm_1'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Failed to remove payment method'),
          ),
        ),
      );
    });
  });
}
