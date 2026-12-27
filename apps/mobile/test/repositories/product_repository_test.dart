import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/product_model.dart';
import 'package:flutter_app/repositories/product_repository.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/iap/purchase_not_completed.dart';
import 'package:flutter_app/services/iap_service.dart';
import 'package:flutter_app/services/subscription_sync_service.dart';
import 'package:flutter_stripe/flutter_stripe.dart' as stripe;
import 'package:in_app_purchase/in_app_purchase.dart';
import 'package:in_app_purchase_platform_interface/in_app_purchase_platform_interface.dart';
import 'package:mockito/mockito.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_platform_interface.dart';

import '../blocs/auth/auth_bloc_test.mocks.dart' show MockApiClient;
import '../support/iap_fakes.dart';

Product _stripeProduct() {
  return Product(
    id: 'prod-1',
    name: 'Credits',
    description: 'Credits pack',
    priceCents: 499,
    currency: 'USD',
    isConsumable: true,
    value: 50,
    stripeProductId: 'stripe_credits',
  );
}

ProductDetails _listing(String id) => ProductDetails(
  id: id,
  title: 'Credits',
  description: 'Credits pack',
  price: '\$4.99',
  rawPrice: 4.99,
  currencyCode: 'USD',
);

Product _iapProduct({
  String? appleProductId = 'credits_ios',
  String? googleProductId,
}) {
  return Product(
    id: 'prod-1',
    name: 'Credits',
    description: 'Credits pack',
    priceCents: 499,
    currency: 'USD',
    isConsumable: true,
    value: 50,
    appleProductId: appleProductId,
    googleProductId: googleProductId,
    iapProductDetails: _listing((googleProductId ?? appleProductId)!),
  );
}

class FailingSharedPreferencesStore extends SharedPreferencesStorePlatform {
  FailingSharedPreferencesStore({
    this.failSetValue = false,
    this.failRemove = false,
  });

  final bool failSetValue;
  final bool failRemove;
  final Map<String, Object> data = {};

  @override
  Future<bool> clear() async {
    data.clear();
    return true;
  }

  @override
  Future<Map<String, Object>> getAll() async => Map<String, Object>.from(data);

  @override
  Future<bool> remove(String key) async {
    if (failRemove) {
      throw StateError('preferences remove failed');
    }
    data.remove(key);
    return true;
  }

  @override
  Future<bool> setValue(String valueType, String key, Object value) async {
    if (failSetValue) {
      throw StateError('preferences write failed');
    }
    data[key] = value;
    return true;
  }
}

class TestProductRepository extends ProductRepository {
  TestProductRepository({
    required super.apiClient,
    FakeIAPService? fakeIAPService,
    FakeSubscriptionSyncService? fakeSyncService,
  }) : _fakeIAPService = fakeIAPService,
       _fakeSyncService = fakeSyncService;

  final FakeIAPService? _fakeIAPService;
  final FakeSubscriptionSyncService? _fakeSyncService;

  bool iapAvailable = false;
  bool stripeAvailable = false;
  int stripeNextActionCallCount = 0;
  String? handledStripeClientSecret;

  @override
  IAPService get iapService => _fakeIAPService ?? super.iapService;

  @override
  SubscriptionSyncService get syncService =>
      _fakeSyncService ?? super.syncService;

  @override
  bool get isIAPAvailable => iapAvailable;

  @override
  bool get isStripeAvailable => stripeAvailable;

  @override
  Future<void> handleStripeNextAction(String clientSecret) async {
    stripeNextActionCallCount += 1;
    handledStripeClientSecret = clientSecret;
  }
}

class DynamicAvailabilityProductRepository extends TestProductRepository {
  DynamicAvailabilityProductRepository({required super.apiClient});

  bool failIAPAfterRouting = false;
  bool failStripeAfterRouting = false;
  int _iapAvailabilityReads = 0;
  int _stripeAvailabilityReads = 0;

  @override
  bool get isIAPAvailable {
    if (failIAPAfterRouting) {
      return _iapAvailabilityReads++ == 0;
    }
    return super.isIAPAvailable;
  }

  @override
  bool get isStripeAvailable {
    if (failStripeAfterRouting) {
      return _stripeAvailabilityReads++ == 0;
    }
    return super.isStripeAvailable;
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('ProductRepository', () {
    late MockApiClient mockApiClient;
    late ProductRepository repository;

    setUp(() {
      SharedPreferences.setMockInitialValues({});
      mockApiClient = MockApiClient();
      when(mockApiClient.baseUrl).thenReturn('http://test');
      repository = ProductRepository(apiClient: mockApiClient);
    });

    tearDown(() {
      debugDefaultTargetPlatformOverride = null;
      SharedPreferences.setMockInitialValues({});
    });

    test('exposes backing payment services and availability', () {
      expect(repository.iapService, isA<IAPService>());
      expect(repository.stripeService, isNotNull);
      expect(repository.syncService, isA<SubscriptionSyncService>());
      expect(repository.isIAPAvailable, isA<bool>());
      expect(repository.isStripeAvailable, isA<bool>());
    });

    test(
      'handleStripeNextAction delegates the client secret to Stripe',
      () async {
        const stripeChannel = MethodChannel(
          'flutter.stripe/payments',
          JSONMethodCodec(),
        );
        final stripeCalls = <MethodCall>[];
        stripe.Stripe.publishableKey = 'pk_test_123';
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(stripeChannel, (call) async {
              stripeCalls.add(call);
              if (call.method != 'handleNextAction') {
                return null;
              }
              return {
                'paymentIntent': {
                  'id': 'pi_123',
                  'amount': 499,
                  'created': '10',
                  'currency': 'USD',
                  'status': 'Succeeded',
                  'clientSecret': 'pi_secret_123',
                  'livemode': false,
                  'paymentMethodId': 'pm_123',
                  'captureMethod': 'Automatic',
                  'confirmationMethod': 'Automatic',
                },
              };
            });
        addTearDown(() {
          stripe.Stripe.publishableKey = '';
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
              .setMockMethodCallHandler(stripeChannel, null);
        });

        await repository.handleStripeNextAction('pi_secret_123');

        final stripeCall = stripeCalls.singleWhere(
          (call) => call.method == 'handleNextAction',
        );
        expect(stripeCall.method, 'handleNextAction');
        expect(
          stripeCall.arguments,
          containsPair('paymentIntentClientSecret', 'pi_secret_123'),
        );
      },
    );

    test('getProducts returns parsed list', () async {
      when(mockApiClient.get('/api/products/')).thenAnswer(
        (_) async => [
          {
            'id': 'prod-1',
            'name': 'Credits',
            'description': 'Credits pack',
            'priceCents': 499,
            'currency': 'USD',
            'isConsumable': true,
            'value': 50,
            'metadata': {'type': 'credits'},
            'googleProductId': 'credits_50',
            'stripeProductId': 'stripe_credits',
          },
        ],
      );

      final products = await repository.getProducts();

      expect(products, isA<List<Product>>());
      expect(products.length, 1);
      expect(products.first.id, 'prod-1');
      expect(products.first.isCreditsProduct, isTrue);
    });

    test('getProducts rejects an answer that is not a list', () async {
      when(
        mockApiClient.get('/api/products/'),
      ).thenAnswer((_) async => {'error': 'bad'});

      await expectLater(repository.getProducts(), throwsA(isA<Exception>()));
    });

    test('getProducts throws with descriptive error', () async {
      when(
        mockApiClient.get('/api/products/'),
      ).thenThrow(Exception('network down'));

      expect(() async => repository.getProducts(), throwsA(isA<Exception>()));
    });

    test('getUserCredits returns credits value', () async {
      when(
        mockApiClient.get('/api/users/credits/'),
      ).thenAnswer((_) async => {'credits': 12});

      final credits = await repository.getUserCredits('user-1');

      expect(credits, 12);
    });

    test('getUserCredits does not invent a balance', () async {
      when(
        mockApiClient.get('/api/users/credits/'),
      ).thenAnswer((_) async => {});

      await expectLater(
        repository.getUserCredits('user-1'),
        throwsA(isA<Exception>()),
      );
    });

    test('getUserCredits throws when API fails', () async {
      when(
        mockApiClient.get('/api/users/credits/'),
      ).thenThrow(Exception('credits error'));

      expect(
        () => repository.getUserCredits('user-1'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Failed to get user credits'),
          ),
        ),
      );
    });

    test('hasUserPurchasedPremiumPack returns flag', () async {
      when(
        mockApiClient.get('/api/users/premium-pack/'),
      ).thenAnswer((_) async => {'hasPremiumPack': true});

      final hasPremium = await repository.hasUserPurchasedPremiumPack('user-1');

      expect(hasPremium, isTrue);
    });

    test('hasUserPurchasedPremiumPack does not guess', () async {
      when(
        mockApiClient.get('/api/users/premium-pack/'),
      ).thenAnswer((_) async => {});

      await expectLater(
        repository.hasUserPurchasedPremiumPack('user-1'),
        throwsA(isA<Exception>()),
      );
    });

    test('hasUserPurchasedPremiumPack throws when API fails', () async {
      when(
        mockApiClient.get('/api/users/premium-pack/'),
      ).thenThrow(Exception('premium error'));

      expect(
        () => repository.hasUserPurchasedPremiumPack('user-1'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Failed to check premium pack status'),
          ),
        ),
      );
    });

    test(
      'purchaseProduct throws when no payment method is available',
      () async {
        final testRepository = TestProductRepository(apiClient: mockApiClient);
        testRepository.iapAvailable = false;
        testRepository.stripeAvailable = false;

        final product = Product(
          id: 'prod-1',
          name: 'Credits',
          description: 'Credits pack',
          priceCents: 499,
          currency: 'USD',
          isConsumable: true,
          value: 50,
          appleProductId: 'credits_ios',
          stripeProductId: 'stripe_credits',
        );

        expect(
          () => testRepository.purchaseProduct(
            userId: 'user-1',
            product: product,
          ),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('No payment method available'),
            ),
          ),
        );
      },
    );

    test(
      'purchaseProduct reports IAP unavailability if store support drops mid-flow',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
        final testRepository = DynamicAvailabilityProductRepository(
          apiClient: mockApiClient,
        )..failIAPAfterRouting = true;

        await expectLater(
          testRepository.purchaseProduct(
            userId: 'user-1',
            product: _iapProduct(),
          ),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('In-app purchases are not available'),
            ),
          ),
        );
      },
    );

    test(
      'purchaseProduct reports Stripe unavailability if support drops mid-flow',
      () async {
        final testRepository = DynamicAvailabilityProductRepository(
          apiClient: mockApiClient,
        )..failStripeAfterRouting = true;

        await expectLater(
          testRepository.purchaseProduct(
            userId: 'user-1',
            product: _stripeProduct(),
          ),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Stripe payments are not available'),
            ),
          ),
        );
      },
    );

    test(
      'purchaseProduct completes immediately when Stripe already succeeded',
      () async {
        final testRepository = TestProductRepository(apiClient: mockApiClient)
          ..stripeAvailable = true;

        final product = Product(
          id: 'prod-1',
          name: 'Credits',
          description: 'Credits pack',
          priceCents: 499,
          currency: 'USD',
          isConsumable: true,
          value: 50,
          stripeProductId: 'stripe_credits',
        );

        when(mockApiClient.get('/api/payments/payment-methods/')).thenAnswer(
          (_) async => [
            {
              'id': 'card-1',
              'userId': 'user-1',
              'isDefault': true,
              'stripePaymentMethodId': 'pm_123',
            },
          ],
        );
        when(
          mockApiClient.post(
            '/api/products/purchase-with-stripe/',
            data: anyNamed('data'),
          ),
        ).thenAnswer(
          (_) async => {
            'purchase': {'id': 'purchase-1', 'status': 'SUCCEEDED'},
            'paymentIntentStatus': 'succeeded',
          },
        );

        await testRepository.purchaseProduct(
          userId: 'user-1',
          product: product,
        );

        expect(testRepository.stripeNextActionCallCount, 0);
        verifyNever(
          mockApiClient.post(
            '/api/products/finalize-stripe-purchase/',
            data: anyNamed('data'),
          ),
        );
      },
    );

    test(
      'purchaseProduct falls back to a new Stripe request id when preferences cannot persist',
      () async {
        SharedPreferencesStorePlatform.instance = FailingSharedPreferencesStore(
          failSetValue: true,
        );
        final testRepository = TestProductRepository(apiClient: mockApiClient)
          ..stripeAvailable = true;
        final product = _stripeProduct();
        String? requestId;

        when(mockApiClient.get('/api/payments/payment-methods/')).thenAnswer(
          (_) async => [
            {
              'id': 'card-1',
              'userId': 'user-1',
              'isDefault': true,
              'stripePaymentMethodId': 'pm_123',
            },
          ],
        );
        when(
          mockApiClient.post(
            '/api/products/purchase-with-stripe/',
            data: anyNamed('data'),
          ),
        ).thenAnswer((invocation) async {
          final data = invocation.namedArguments[#data] as Map<String, dynamic>;
          requestId = data['requestId'] as String?;
          return {
            'purchase': {'id': 'purchase-1', 'status': 'SUCCEEDED'},
            'paymentIntentStatus': 'succeeded',
          };
        });

        await expectLater(
          testRepository.purchaseProduct(userId: 'user-1', product: product),
          completes,
        );

        expect(requestId, isNotNull);
        expect(requestId, isNotEmpty);
      },
    );

    test(
      'purchaseProduct completes when clearing the Stripe request id fails',
      () async {
        SharedPreferencesStorePlatform.instance = FailingSharedPreferencesStore(
          failRemove: true,
        );
        final testRepository = TestProductRepository(apiClient: mockApiClient)
          ..stripeAvailable = true;
        final product = _stripeProduct();

        when(mockApiClient.get('/api/payments/payment-methods/')).thenAnswer(
          (_) async => [
            {
              'id': 'card-1',
              'userId': 'user-1',
              'isDefault': true,
              'stripePaymentMethodId': 'pm_123',
            },
          ],
        );
        when(
          mockApiClient.post(
            '/api/products/purchase-with-stripe/',
            data: anyNamed('data'),
          ),
        ).thenAnswer(
          (_) async => {
            'purchase': {'id': 'purchase-1', 'status': 'SUCCEEDED'},
            'paymentIntentStatus': 'succeeded',
          },
        );

        await expectLater(
          testRepository.purchaseProduct(userId: 'user-1', product: product),
          completes,
        );
      },
    );

    test(
      'purchaseProduct finalizes Stripe purchase after required action',
      () async {
        final testRepository = TestProductRepository(apiClient: mockApiClient)
          ..stripeAvailable = true;

        final product = Product(
          id: 'prod-1',
          name: 'Credits',
          description: 'Credits pack',
          priceCents: 499,
          currency: 'USD',
          isConsumable: true,
          value: 50,
          stripeProductId: 'stripe_credits',
        );

        when(mockApiClient.get('/api/payments/payment-methods/')).thenAnswer(
          (_) async => [
            {
              'id': 'card-1',
              'userId': 'user-1',
              'brand': 'visa',
              'last4': '4242',
              'expMonth': '12',
              'expYear': '2030',
              'isDefault': true,
              'stripePaymentMethodId': 'pm_123',
            },
          ],
        );
        when(
          mockApiClient.post(
            '/api/products/purchase-with-stripe/',
            data: anyNamed('data'),
          ),
        ).thenAnswer(
          (_) async => {
            'purchase': {'id': 'purchase-1', 'status': 'PENDING'},
            'paymentIntentClientSecret': 'pi_secret_123',
            'paymentIntentStatus': 'requires_action',
          },
        );
        when(
          mockApiClient.post(
            '/api/products/finalize-stripe-purchase/',
            data: anyNamed('data'),
          ),
        ).thenAnswer(
          (_) async => {
            'purchase': {'id': 'purchase-1', 'status': 'SUCCEEDED'},
            'paymentIntentStatus': 'succeeded',
          },
        );

        await testRepository.purchaseProduct(
          userId: 'user-1',
          product: product,
        );

        expect(testRepository.stripeNextActionCallCount, 1);
        expect(testRepository.handledStripeClientSecret, 'pi_secret_123');
        verify(
          mockApiClient.post(
            '/api/products/finalize-stripe-purchase/',
            data: argThat(
              containsPair('purchaseId', 'purchase-1'),
              named: 'data',
            ),
          ),
        ).called(1);
      },
    );

    test(
      'purchaseProduct fails requires_action response without purchase ID',
      () async {
        final testRepository = TestProductRepository(apiClient: mockApiClient)
          ..stripeAvailable = true;

        final product = Product(
          id: 'prod-1',
          name: 'Credits',
          description: 'Credits pack',
          priceCents: 499,
          currency: 'USD',
          isConsumable: true,
          value: 50,
          stripeProductId: 'stripe_credits',
        );

        when(mockApiClient.get('/api/payments/payment-methods/')).thenAnswer(
          (_) async => [
            {
              'id': 'card-1',
              'userId': 'user-1',
              'isDefault': true,
              'stripePaymentMethodId': 'pm_123',
            },
          ],
        );
        when(
          mockApiClient.post(
            '/api/products/purchase-with-stripe/',
            data: anyNamed('data'),
          ),
        ).thenAnswer(
          (_) async => {
            'purchase': {'id': '   ', 'status': 'PENDING'},
            'paymentIntentClientSecret': 'pi_secret_123',
            'paymentIntentStatus': 'requires_action',
          },
        );

        expect(
          () => testRepository.purchaseProduct(
            userId: 'user-1',
            product: product,
          ),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Stripe purchase response did not include purchase ID'),
            ),
          ),
        );
        expect(testRepository.stripeNextActionCallCount, 0);
        verifyNever(
          mockApiClient.post(
            '/api/products/finalize-stripe-purchase/',
            data: anyNamed('data'),
          ),
        );
      },
    );

    test(
      'purchaseProduct fails when Stripe finalization does not fulfill purchase',
      () async {
        final testRepository = TestProductRepository(apiClient: mockApiClient)
          ..stripeAvailable = true;

        final product = Product(
          id: 'prod-1',
          name: 'Credits',
          description: 'Credits pack',
          priceCents: 499,
          currency: 'USD',
          isConsumable: true,
          value: 50,
          stripeProductId: 'stripe_credits',
        );

        when(mockApiClient.get('/api/payments/payment-methods/')).thenAnswer(
          (_) async => [
            {
              'id': 'card-1',
              'userId': 'user-1',
              'isDefault': true,
              'stripePaymentMethodId': 'pm_123',
            },
          ],
        );
        when(
          mockApiClient.post(
            '/api/products/purchase-with-stripe/',
            data: anyNamed('data'),
          ),
        ).thenAnswer(
          (_) async => {
            'purchase': {'id': 'purchase-1', 'status': 'PENDING'},
            'paymentIntentClientSecret': 'pi_secret_123',
            'paymentIntentStatus': 'requires_action',
          },
        );
        when(
          mockApiClient.post(
            '/api/products/finalize-stripe-purchase/',
            data: anyNamed('data'),
          ),
        ).thenAnswer(
          (_) async => {
            'purchase': {'id': 'purchase-1', 'status': 'PENDING'},
            'paymentIntentStatus': 'succeeded',
          },
        );

        expect(
          () => testRepository.purchaseProduct(
            userId: 'user-1',
            product: product,
          ),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Purchase was not fulfilled by the server'),
            ),
          ),
        );
      },
    );

    test(
      'purchaseProduct selects the first Stripe card when none is default',
      () async {
        final testRepository = TestProductRepository(apiClient: mockApiClient)
          ..stripeAvailable = true;
        final product = _stripeProduct();

        when(mockApiClient.get('/api/payments/payment-methods/')).thenAnswer(
          (_) async => [
            {
              'id': 'card-1',
              'userId': 'user-1',
              'isDefault': false,
              'stripePaymentMethodId': 'pm_first',
            },
            {
              'id': 'card-2',
              'userId': 'user-1',
              'isDefault': false,
              'stripePaymentMethodId': 'pm_second',
            },
          ],
        );
        when(
          mockApiClient.post(
            '/api/products/purchase-with-stripe/',
            data: anyNamed('data'),
          ),
        ).thenAnswer(
          (_) async => {
            'purchase': {'id': 'purchase-1', 'status': 'SUCCEEDED'},
            'paymentIntentStatus': 'succeeded',
          },
        );

        await testRepository.purchaseProduct(
          userId: 'user-1',
          product: product,
        );

        verify(
          mockApiClient.post(
            '/api/products/purchase-with-stripe/',
            data: argThat(
              containsPair('paymentMethodId', 'pm_first'),
              named: 'data',
            ),
          ),
        ).called(1);
      },
    );

    test(
      'purchaseProduct does not blame a missing card when cards cannot load',
      () async {
        final testRepository = TestProductRepository(apiClient: mockApiClient)
          ..stripeAvailable = true;
        final product = _stripeProduct();

        when(
          mockApiClient.get('/api/payments/payment-methods/'),
        ).thenAnswer((_) async => throw StateError('cards unavailable'));

        await expectLater(
          testRepository.purchaseProduct(userId: 'user-1', product: product),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('cards unavailable'),
            ),
          ),
        );
        verifyNever(
          mockApiClient.post(
            '/api/products/purchase-with-stripe/',
            data: anyNamed('data'),
          ),
        );
      },
    );

    test('purchaseProduct handles non-string Stripe response maps', () async {
      final testRepository = TestProductRepository(apiClient: mockApiClient)
        ..stripeAvailable = true;
      final product = _stripeProduct();

      when(mockApiClient.get('/api/payments/payment-methods/')).thenAnswer(
        (_) async => [
          {
            'id': 'card-1',
            'userId': 'user-1',
            'isDefault': true,
            'stripePaymentMethodId': 'pm_123',
          },
        ],
      );
      when(
        mockApiClient.post(
          '/api/products/purchase-with-stripe/',
          data: anyNamed('data'),
        ),
      ).thenAnswer(
        (_) async => <dynamic, dynamic>{
          'purchase': <dynamic, dynamic>{
            'id': 'purchase-1',
            'status': 'SUCCEEDED',
          },
          'paymentIntentStatus': 'succeeded',
        },
      );

      await expectLater(
        testRepository.purchaseProduct(userId: 'user-1', product: product),
        completes,
      );
    });

    test(
      'purchaseProduct treats blank Stripe status fields as unfulfilled',
      () async {
        final testRepository = TestProductRepository(apiClient: mockApiClient)
          ..stripeAvailable = true;
        final product = _stripeProduct();

        when(mockApiClient.get('/api/payments/payment-methods/')).thenAnswer(
          (_) async => [
            {
              'id': 'card-1',
              'userId': 'user-1',
              'isDefault': true,
              'stripePaymentMethodId': 'pm_123',
            },
          ],
        );
        when(
          mockApiClient.post(
            '/api/products/purchase-with-stripe/',
            data: anyNamed('data'),
          ),
        ).thenAnswer(
          (_) async => {
            'purchase': {'id': 123, 'status': '   '},
            'paymentIntentClientSecret': '   ',
            'paymentIntentStatus': 7,
          },
        );

        await expectLater(
          testRepository.purchaseProduct(userId: 'user-1', product: product),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Purchase was not fulfilled by the server'),
            ),
          ),
        );
        expect(testRepository.stripeNextActionCallCount, 0);
        verifyNever(
          mockApiClient.post(
            '/api/products/finalize-stripe-purchase/',
            data: anyNamed('data'),
          ),
        );
      },
    );

    test('purchaseProduct fails when Stripe response is malformed', () async {
      final testRepository = TestProductRepository(apiClient: mockApiClient)
        ..stripeAvailable = true;
      final product = _stripeProduct();

      when(mockApiClient.get('/api/payments/payment-methods/')).thenAnswer(
        (_) async => [
          {
            'id': 'card-1',
            'userId': 'user-1',
            'isDefault': true,
            'stripePaymentMethodId': 'pm_123',
          },
        ],
      );
      when(
        mockApiClient.post(
          '/api/products/purchase-with-stripe/',
          data: anyNamed('data'),
        ),
      ).thenAnswer((_) async => 'malformed');

      await expectLater(
        testRepository.purchaseProduct(userId: 'user-1', product: product),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Purchase was not fulfilled by the server'),
          ),
        ),
      );
    });

    test(
      'purchaseProduct reports incomplete Stripe payment statuses',
      () async {
        final testRepository = TestProductRepository(apiClient: mockApiClient)
          ..stripeAvailable = true;
        final product = _stripeProduct();

        when(mockApiClient.get('/api/payments/payment-methods/')).thenAnswer(
          (_) async => [
            {
              'id': 'card-1',
              'userId': 'user-1',
              'isDefault': true,
              'stripePaymentMethodId': 'pm_123',
            },
          ],
        );
        when(
          mockApiClient.post(
            '/api/products/purchase-with-stripe/',
            data: anyNamed('data'),
          ),
        ).thenAnswer(
          (_) async => {
            'purchase': {'id': 'purchase-1', 'status': 'PENDING'},
            'paymentIntentStatus': 'processing',
          },
        );

        await expectLater(
          testRepository.purchaseProduct(userId: 'user-1', product: product),
          throwsA(
            isA<PurchaseNotCompleted>().having(
              (e) => e.toString(),
              'message',
              contains('still being processed'),
            ),
          ),
        );
      },
    );

    test(
      'purchaseProduct clears Stripe request when initial payment needs a new card',
      () async {
        SharedPreferences.setMockInitialValues({});
        final testRepository = TestProductRepository(apiClient: mockApiClient)
          ..stripeAvailable = true;
        final product = _stripeProduct();
        final requestIds = <String>[];
        var attempts = 0;

        when(mockApiClient.get('/api/payments/payment-methods/')).thenAnswer(
          (_) async => [
            {
              'id': 'card-1',
              'userId': 'user-1',
              'isDefault': true,
              'stripePaymentMethodId': 'pm_123',
            },
          ],
        );
        when(
          mockApiClient.post(
            '/api/products/purchase-with-stripe/',
            data: anyNamed('data'),
          ),
        ).thenAnswer((invocation) async {
          final data = invocation.namedArguments[#data] as Map<String, dynamic>;
          requestIds.add(data['requestId'] as String);
          attempts += 1;

          if (attempts == 1) {
            return {
              'purchase': {'id': 'purchase-1', 'status': 'PENDING'},
              'paymentIntentStatus': 'requires_payment_method',
            };
          }

          return {
            'purchase': {'id': 'purchase-2', 'status': 'SUCCEEDED'},
            'paymentIntentStatus': 'succeeded',
          };
        });

        await expectLater(
          testRepository.purchaseProduct(userId: 'user-1', product: product),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Payment method failed'),
            ),
          ),
        );

        await expectLater(
          testRepository.purchaseProduct(userId: 'user-1', product: product),
          completes,
        );

        expect(requestIds, hasLength(2));
        expect(requestIds.first, isNot(requestIds.last));
      },
    );

    test(
      'purchaseProduct clears Stripe request when finalization needs a new card',
      () async {
        final testRepository = TestProductRepository(apiClient: mockApiClient)
          ..stripeAvailable = true;
        final product = _stripeProduct();

        when(mockApiClient.get('/api/payments/payment-methods/')).thenAnswer(
          (_) async => [
            {
              'id': 'card-1',
              'userId': 'user-1',
              'isDefault': true,
              'stripePaymentMethodId': 'pm_123',
            },
          ],
        );
        when(
          mockApiClient.post(
            '/api/products/purchase-with-stripe/',
            data: anyNamed('data'),
          ),
        ).thenAnswer(
          (_) async => {
            'purchase': {'id': 'purchase-1', 'status': 'PENDING'},
            'paymentIntentClientSecret': 'pi_secret_123',
            'paymentIntentStatus': 'requires_action',
          },
        );
        when(
          mockApiClient.post(
            '/api/products/finalize-stripe-purchase/',
            data: anyNamed('data'),
          ),
        ).thenAnswer(
          (_) async => {
            'purchase': {'id': 'purchase-1', 'status': 'PENDING'},
            'paymentIntentStatus': 'requires_payment_method',
          },
        );

        await expectLater(
          testRepository.purchaseProduct(userId: 'user-1', product: product),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Payment method failed'),
            ),
          ),
        );
        expect(testRepository.stripeNextActionCallCount, 1);
      },
    );

    group('Stripe request id', () {
      late TestProductRepository stripeRepository;
      late List<String> requestIds;
      late Object Function() answer;

      setUp(() {
        stripeRepository = TestProductRepository(apiClient: mockApiClient)
          ..stripeAvailable = true;
        requestIds = [];
        when(mockApiClient.get('/api/payments/payment-methods/')).thenAnswer(
          (_) async => [
            {
              'id': 'card-1',
              'userId': 'user-1',
              'isDefault': true,
              'stripePaymentMethodId': 'pm_123',
            },
          ],
        );
        when(
          mockApiClient.post(
            '/api/products/purchase-with-stripe/',
            data: anyNamed('data'),
          ),
        ).thenAnswer((invocation) async {
          final data = invocation.namedArguments[#data] as Map<String, dynamic>;
          requestIds.add(data['requestId'] as String);
          final result = answer();
          if (result is Exception) throw result;
          return result;
        });
      });

      Future<void> buyTwice(Exception firstError) async {
        answer = () => firstError;
        await expectLater(
          stripeRepository.purchaseProduct(
            userId: 'user-1',
            product: _stripeProduct(),
          ),
          throwsA(isA<ApiException>()),
        );
        answer = () => {
          'purchase': {'id': 'purchase-1', 'status': 'SUCCEEDED'},
          'paymentIntentStatus': 'succeeded',
        };
        await stripeRepository.purchaseProduct(
          userId: 'user-1',
          product: _stripeProduct(),
        );
      }

      // The customer may already have been charged.
      for (final error in const [
        ApiException.network(),
        ApiException('Server error', statusCode: 500),
        ApiException('Try again', statusCode: 503),
        ApiException(
          'Still running',
          statusCode: 409,
          code: 'REQUEST_IN_PROGRESS',
        ),
        ApiException('Already owned', statusCode: 409),
      ]) {
        test('is reused after "$error"', () async {
          await buyTwice(error);
          expect(requestIds.last, requestIds.first);
        });
      }

      for (final error in const [
        ApiException('Card declined', statusCode: 402),
        ApiException('Ended', statusCode: 409, code: 'REQUEST_ENDED'),
      ]) {
        test('is replaced after "$error"', () async {
          await buyTwice(error);
          expect(requestIds.last, isNot(requestIds.first));
        });
      }
    });

    test('restorePurchases completes when IAP is unavailable', () async {
      final testRepository = TestProductRepository(apiClient: mockApiClient);
      testRepository.iapAvailable = false;

      await expectLater(testRepository.restorePurchases('user-1'), completes);
    });

    test(
      'initializeProductServices configures subscription sync IDs for Apple',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
        final fakeIAPService = FakeIAPService()..available = true;
        final fakeSyncService = FakeSubscriptionSyncService();
        final testRepository = TestProductRepository(
          apiClient: mockApiClient,
          fakeIAPService: fakeIAPService,
          fakeSyncService: fakeSyncService,
        )..iapAvailable = true;

        when(mockApiClient.get('/api/subscriptions/plans/')).thenAnswer(
          (_) async => [
            {'appleProductId': 'sub.monthly'},
            {'appleProductId': '  sub.annual  '},
            {'googleProductId': 'android.only'},
            {},
          ],
        );
        when(mockApiClient.get('/api/products/')).thenAnswer(
          (_) async => [
            {
              'id': 'prod-1',
              'name': 'Credits',
              'description': 'Credits pack',
              'priceCents': 499,
              'currency': 'USD',
              'isConsumable': true,
              'value': 50,
              'appleProductId': 'credits_ios',
            },
          ],
        );

        await testRepository.initializeProductServices();
        await testRepository.getProducts();

        expect(fakeIAPService.initializeCallCount, 1);
        expect(fakeSyncService.initializeCallCount, 1);
        expect(fakeIAPService.subscriptionProductIds, {
          'sub.monthly',
          'sub.annual',
        });
        expect(fakeSyncService.subscriptionProductIds, {
          'sub.monthly',
          'sub.annual',
        });
        expect(fakeIAPService.consumableProductIds, {'credits_ios'});
        expect(fakeIAPService.loadedProductIds, {'credits_ios'});
      },
    );

    test(
      'initializeProductServices continues with empty subscription ids when plan loading fails',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
        final fakeIAPService = FakeIAPService()..available = false;
        final fakeSyncService = FakeSubscriptionSyncService();
        final testRepository = TestProductRepository(
          apiClient: mockApiClient,
          fakeIAPService: fakeIAPService,
          fakeSyncService: fakeSyncService,
        );

        when(
          mockApiClient.get('/api/subscriptions/plans/'),
        ).thenAnswer((_) async => throw StateError('plans unavailable'));
        when(mockApiClient.get('/api/products/')).thenAnswer(
          (_) async => [
            {
              'id': 'prod-1',
              'name': 'Credits',
              'description': 'Credits pack',
              'priceCents': 499,
              'currency': 'USD',
              'isConsumable': true,
              'value': 50,
              'appleProductId': 'credits_ios',
            },
          ],
        );

        await testRepository.initializeProductServices();
        await testRepository.getProducts();

        expect(fakeIAPService.subscriptionProductIds, isEmpty);
        expect(fakeSyncService.subscriptionProductIds, isEmpty);
        expect(fakeIAPService.consumableProductIds, {'credits_ios'});
      },
    );

    test('getProducts attaches loaded IAP product details', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      final productDetails = ProductDetails(
        id: 'credits_ios',
        title: '50 Credits',
        description: 'Credits pack',
        price: r'$4.99',
        rawPrice: 4.99,
        currencyCode: 'USD',
      );
      final fakeIAPService = FakeIAPService()
        ..available = true
        ..productsToLoad = [productDetails];
      final fakeSyncService = FakeSubscriptionSyncService();
      final testRepository = TestProductRepository(
        apiClient: mockApiClient,
        fakeIAPService: fakeIAPService,
        fakeSyncService: fakeSyncService,
      )..iapAvailable = true;

      when(
        mockApiClient.get('/api/subscriptions/plans/'),
      ).thenAnswer((_) async => []);
      when(mockApiClient.get('/api/products/')).thenAnswer(
        (_) async => [
          {
            'id': 'prod-1',
            'name': 'Credits',
            'description': 'Credits pack',
            'priceCents': 499,
            'currency': 'USD',
            'isConsumable': true,
            'value': 50,
            'appleProductId': 'credits_ios',
          },
        ],
      );

      await testRepository.initializeProductServices();
      final products = await testRepository.getProducts();

      expect(fakeIAPService.loadedProductIds, {'credits_ios'});
      expect(products.single.iapProductDetails, same(productDetails));
      expect(products.single.displayPrice, r'$4.99');
    });

    test(
      'a late catalog read cannot replace the next account’s consumables or price',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.android;
        final fakeStore = FakeIAPService()..available = true;
        final repository = TestProductRepository(
          apiClient: mockApiClient,
          fakeIAPService: fakeStore,
        )..iapAvailable = true;
        final first = Completer<List<Map<String, dynamic>>>();
        var reads = 0;
        Map<String, dynamic> item(String sku) => {
          'id': sku,
          'name': sku,
          'isConsumable': true,
          'googleProductId': sku,
        };
        when(mockApiClient.get('/api/products/')).thenAnswer((_) async {
          if (++reads == 1) return first.future;
          return [item('custom_credits')];
        });

        final earlier = repository.getProducts();
        fakeStore.accountGeneration++;
        fakeStore.productsToLoad = [
          ProductDetails(
            id: 'custom_credits',
            title: 'Credits',
            description: '',
            price: '¥450',
            rawPrice: 450,
            currencyCode: 'JPY',
          ),
        ];
        final latest = await repository.getProducts();
        expect(latest.single.displayPrice, '¥450');
        expect(fakeStore.consumableProductIds, {'custom_credits'});
        first.complete([item('earlier_sku')]);
        await earlier;
        expect(fakeStore.consumableProductIds, {'custom_credits'});
        fakeStore.productsToLoad = [
          ProductDetails(
            id: 'custom_credits',
            title: 'Credits',
            description: '',
            price: '¥500',
            rawPrice: 500,
            currencyCode: 'JPY',
          ),
        ];
        expect((await repository.getProducts()).single.displayPrice, '¥500');
      },
    );

    test('getProducts leaves unmatched IAP details off products', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      final productDetails = ProductDetails(
        id: 'other_ios',
        title: 'Other',
        description: 'Other product',
        price: r'$9.99',
        rawPrice: 9.99,
        currencyCode: 'USD',
      );
      final fakeIAPService = FakeIAPService()
        ..available = true
        ..productsToLoad = [productDetails];
      final fakeSyncService = FakeSubscriptionSyncService();
      final testRepository = TestProductRepository(
        apiClient: mockApiClient,
        fakeIAPService: fakeIAPService,
        fakeSyncService: fakeSyncService,
      )..iapAvailable = true;

      when(
        mockApiClient.get('/api/subscriptions/plans/'),
      ).thenAnswer((_) async => []);
      when(mockApiClient.get('/api/products/')).thenAnswer(
        (_) async => [
          {
            'id': 'prod-1',
            'name': 'Credits',
            'description': 'Credits pack',
            'priceCents': 499,
            'currency': 'USD',
            'isConsumable': true,
            'value': 50,
            'appleProductId': 'credits_ios',
          },
        ],
      );

      await testRepository.initializeProductServices();
      final products = await testRepository.getProducts();

      expect(fakeIAPService.loadProductsCallCount, 1);
      expect(fakeIAPService.loadedProductIds, {'credits_ios'});
      expect(products.single.iapProductDetails, isNull);
      expect(products.single.displayPrice, r'$4.99');
    });

    test(
      'initializeProductServices configures Google subscription ids on Android',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.android;
        final fakeIAPService = FakeIAPService()..available = false;
        final fakeSyncService = FakeSubscriptionSyncService();
        final testRepository = TestProductRepository(
          apiClient: mockApiClient,
          fakeIAPService: fakeIAPService,
          fakeSyncService: fakeSyncService,
        );

        when(mockApiClient.get('/api/subscriptions/plans/')).thenAnswer(
          (_) async => [
            {'googleProductId': ' sub.monthly.google '},
            {'appleProductId': 'sub.monthly.apple'},
          ],
        );
        when(mockApiClient.get('/api/products/')).thenAnswer(
          (_) async => [
            {
              'id': 'prod-1',
              'name': 'Credits',
              'description': 'Credits pack',
              'priceCents': 499,
              'currency': 'USD',
              'isConsumable': true,
              'value': 50,
              'googleProductId': 'credits_android',
            },
          ],
        );

        await testRepository.initializeProductServices();
        await testRepository.getProducts();

        expect(fakeIAPService.subscriptionProductIds, {'sub.monthly.google'});
        expect(fakeSyncService.subscriptionProductIds, {'sub.monthly.google'});
        expect(fakeIAPService.consumableProductIds, {'credits_android'});
        expect(fakeIAPService.loadedProductIds, isEmpty);
      },
    );

    test(
      'initializeProductServices skips IAP loading when products have no store ids',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
        final fakeIAPService = FakeIAPService()..available = true;
        final fakeSyncService = FakeSubscriptionSyncService();
        final testRepository = TestProductRepository(
          apiClient: mockApiClient,
          fakeIAPService: fakeIAPService,
          fakeSyncService: fakeSyncService,
        )..iapAvailable = true;

        when(
          mockApiClient.get('/api/subscriptions/plans/'),
        ).thenAnswer((_) async => []);
        when(mockApiClient.get('/api/products/')).thenAnswer(
          (_) async => [
            {
              'id': 'prod-1',
              'name': 'Credits',
              'description': 'Credits pack',
              'priceCents': 499,
              'currency': 'USD',
              'isConsumable': true,
              'value': 50,
            },
          ],
        );

        await testRepository.initializeProductServices();

        expect(fakeIAPService.loadProductsCallCount, 0);
        expect(fakeIAPService.loadedProductIds, isEmpty);
        expect(fakeIAPService.consumableProductIds, isEmpty);
      },
    );

    test(
      'initializeProductServices initializes Stripe when available',
      () async {
        final fakeIAPService = FakeIAPService()..available = false;
        final fakeSyncService = FakeSubscriptionSyncService();
        final testRepository = TestProductRepository(
          apiClient: mockApiClient,
          fakeIAPService: fakeIAPService,
          fakeSyncService: fakeSyncService,
        )..stripeAvailable = true;

        when(
          mockApiClient.get('/api/subscriptions/plans/'),
        ).thenAnswer((_) async => []);
        when(mockApiClient.get('/api/products/')).thenAnswer((_) async => []);

        await expectLater(
          testRepository.initializeProductServices(),
          completes,
        );

        expect(fakeIAPService.initializeCallCount, 1);
        expect(fakeSyncService.initializeCallCount, 1);
        expect(fakeIAPService.loadProductsCallCount, 0);
      },
    );

    test(
      'purchaseProduct waits for purchase update then syncs IAP purchases',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
        final fakeIAPService = FakeIAPService()..available = true;
        final fakeSyncService = FakeSubscriptionSyncService();
        final testRepository = TestProductRepository(
          apiClient: mockApiClient,
          fakeIAPService: fakeIAPService,
          fakeSyncService: fakeSyncService,
        )..iapAvailable = true;

        final product = Product(
          id: 'prod-1',
          name: 'Credits',
          description: 'Credits pack',
          priceCents: 499,
          currency: 'USD',
          isConsumable: true,
          value: 50,
          appleProductId: 'credits_ios',
          iapProductDetails: _listing('credits_ios'),
        );

        await testRepository.purchaseProduct(
          userId: 'user-1',
          product: product,
        );

        expect(fakeIAPService.purchaseProductCallCount, 1);
        expect(fakeIAPService.lastPurchasedProductId, 'credits_ios');
        expect(fakeIAPService.lastPurchasedUserId, 'user-1');
        expect(fakeIAPService.lastPurchasedConsumable, isTrue);
        expect(fakeIAPService.waitProductIds, ['credits_ios']);
        expect(fakeSyncService.syncCallCount, 1);
      },
    );

    test(
      'purchaseProduct does not sync when waiting for updates times out',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
        final fakeIAPService = FakeIAPService()
          ..available = true
          ..waitError = TimeoutException('timed out');
        final fakeSyncService = FakeSubscriptionSyncService();
        final testRepository = TestProductRepository(
          apiClient: mockApiClient,
          fakeIAPService: fakeIAPService,
          fakeSyncService: fakeSyncService,
        )..iapAvailable = true;

        final product = Product(
          id: 'prod-1',
          name: 'Credits',
          description: 'Credits pack',
          priceCents: 499,
          currency: 'USD',
          isConsumable: true,
          value: 50,
          appleProductId: 'credits_ios',
          iapProductDetails: _listing('credits_ios'),
        );

        await expectLater(
          testRepository.purchaseProduct(userId: 'user-1', product: product),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Could not reach the server'),
            ),
          ),
        );

        expect(fakeIAPService.waitProductIds, ['credits_ios']);
        expect(fakeSyncService.syncCallCount, 0);
      },
    );

    test('purchaseProduct does not sync when purchase is canceled', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      final fakeIAPService = FakeIAPService()
        ..available = true
        ..waitError = const PurchaseNotCompleted.canceled();
      final fakeSyncService = FakeSubscriptionSyncService();
      final testRepository = TestProductRepository(
        apiClient: mockApiClient,
        fakeIAPService: fakeIAPService,
        fakeSyncService: fakeSyncService,
      )..iapAvailable = true;

      final product = Product(
        id: 'prod-1',
        name: 'Credits',
        description: 'Credits pack',
        priceCents: 499,
        currency: 'USD',
        isConsumable: true,
        value: 50,
        appleProductId: 'credits_ios',
        iapProductDetails: _listing('credits_ios'),
      );

      await expectLater(
        testRepository.purchaseProduct(userId: 'user-1', product: product),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            'Purchase canceled.',
          ),
        ),
      );

      expect(fakeSyncService.syncCallCount, 0);
    });

    test(
      'purchaseProduct syncs when Apple reports duplicate ownership',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
        final fakeIAPService = FakeIAPService()
          ..available = true
          ..nextPurchaseUpdate = buildPurchase(
            productId: 'credits_ios',
            status: PurchaseStatus.restored,
          )
          ..purchaseProductError = PlatformException(
            code: 'storekit_duplicate_product_object',
            message: 'duplicate transaction',
          );
        final fakeSyncService = FakeSubscriptionSyncService();
        final testRepository = TestProductRepository(
          apiClient: mockApiClient,
          fakeIAPService: fakeIAPService,
          fakeSyncService: fakeSyncService,
        )..iapAvailable = true;

        final product = Product(
          id: 'prod-1',
          name: 'Credits',
          description: 'Credits pack',
          priceCents: 499,
          currency: 'USD',
          isConsumable: true,
          value: 50,
          appleProductId: 'credits_ios',
          iapProductDetails: _listing('credits_ios'),
        );

        await testRepository.purchaseProduct(
          userId: 'user-1',
          product: product,
        );

        expect(fakeSyncService.lastPurchasedProductId, 'credits_ios');
        expect(fakeSyncService.syncCallCount, 1);
      },
    );

    test('purchaseProduct surfaces non-owned IAP platform failures', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      final fakeIAPService = FakeIAPService()
        ..available = true
        ..purchaseProductError = PlatformException(
          code: 'network',
          message: 'store unavailable',
        );
      final fakeSyncService = FakeSubscriptionSyncService();
      final testRepository = TestProductRepository(
        apiClient: mockApiClient,
        fakeIAPService: fakeIAPService,
        fakeSyncService: fakeSyncService,
      )..iapAvailable = true;

      await expectLater(
        testRepository.purchaseProduct(
          userId: 'user-1',
          product: _iapProduct(),
        ),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Purchase failed: store unavailable'),
          ),
        ),
      );
      expect(fakeSyncService.syncCallCount, 0);
    });

    test(
      'purchaseProduct treats Play Billing already-owned variants as paid',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.android;
        final variants = [
          PlatformException(code: 'ITEM_ALREADY_OWNED'),
          PlatformException(code: 'ITEMALREADYOWNED'),
          PlatformException(code: 'other', message: 'ItemAlreadyOwned'),
        ];

        for (final error in variants) {
          final fakeIAPService = FakeIAPService()
            ..available = true
            ..nextPurchaseUpdate = buildPurchase(
              productId: 'credits_android',
              status: PurchaseStatus.restored,
            )
            ..purchaseProductError = error;
          final fakeSyncService = FakeSubscriptionSyncService();
          final testRepository = TestProductRepository(
            apiClient: mockApiClient,
            fakeIAPService: fakeIAPService,
            fakeSyncService: fakeSyncService,
          )..iapAvailable = true;

          await testRepository.purchaseProduct(
            userId: 'user-1',
            product: _iapProduct(
              appleProductId: null,
              googleProductId: 'credits_android',
            ),
          );

          expect(fakeSyncService.lastPurchasedProductId, 'credits_android');
          expect(fakeSyncService.syncCallCount, 1);
        }
      },
    );

    test(
      'restorePurchases syncs and reports purchases of other accounts',
      () async {
        final fakeIAPService = FakeIAPService()..available = true;
        final fakeSyncService = FakeSubscriptionSyncService();
        final testRepository = TestProductRepository(
          apiClient: mockApiClient,
          fakeIAPService: fakeIAPService,
          fakeSyncService: fakeSyncService,
        )..iapAvailable = true;

        await testRepository.restorePurchases('user-1');

        expect(fakeIAPService.restorePurchasesCallCount, 1);
        expect(fakeIAPService.lastRestoredUserId, 'user-1');
        expect(fakeSyncService.lastReportNotOwned, isTrue);
        expect(fakeSyncService.syncCallCount, 1);
      },
    );

    test('restorePurchases wraps backend sync failures', () async {
      final fakeIAPService = FakeIAPService()..available = true;
      final fakeSyncService = FakeSubscriptionSyncService()
        ..syncError = StateError('sync failed');
      final testRepository = TestProductRepository(
        apiClient: mockApiClient,
        fakeIAPService: fakeIAPService,
        fakeSyncService: fakeSyncService,
      )..iapAvailable = true;

      await expectLater(
        testRepository.restorePurchases('user-1'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Failed to restore purchases'),
          ),
        ),
      );

      expect(fakeIAPService.restorePurchasesCallCount, 1);
      expect(fakeSyncService.syncCallCount, 1);
    });

    test('restorePurchases wraps restore failures', () async {
      final fakeIAPService = FakeIAPService()
        ..available = true
        ..restorePurchasesError = StateError('restore failed');
      final fakeSyncService = FakeSubscriptionSyncService();
      final testRepository = TestProductRepository(
        apiClient: mockApiClient,
        fakeIAPService: fakeIAPService,
        fakeSyncService: fakeSyncService,
      )..iapAvailable = true;

      await expectLater(
        testRepository.restorePurchases('user-1'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('Failed to restore purchases'),
          ),
        ),
      );
      expect(fakeSyncService.syncCallCount, 0);
    });
  });
}
