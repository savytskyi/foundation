// Purchases of the app against the real backend. Skipped by default. Started by
// `npm run test:mobile` in tests/integration, which also starts that backend.
//
// Real: repositories, store sync, networking, API and database. Simulated: the
// store on the phone, Stripe's payment sheet, and the providers of the backend.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart'
    show TargetPlatform, debugDefaultTargetPlatformOverride;
import 'package:flutter/services.dart';
import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/repositories/product_repository.dart';
import 'package:flutter_app/repositories/subscription_repository.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/iap/apple_storekit2_client.dart';
import 'package:flutter_app/services/iap/apple_storekit2_transaction.dart';
import 'package:flutter_app/services/iap/purchase_not_completed.dart';
import 'package:flutter_app/services/stripe_service.dart';
import 'package:flutter_app/services/subscription_sync_service.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/io_client.dart';
import 'package:http/testing.dart';
import 'package:in_app_purchase/in_app_purchase.dart';
import 'package:package_info_plus/package_info_plus.dart';

import 'support/iap_fakes.dart';

const _apiUrl = String.fromEnvironment('ECO_API_URL');
const _controlUrl = String.fromEnvironment('ECO_CONTROL_URL');
const _stripeChannel = MethodChannel(
  'flutter.stripe/payments',
  JSONMethodCodec(),
);

/// The store on the phone: a purchase appears in it and stays until completed.
class _PhoneStore extends FakeIAPService {
  final List<PurchaseDetails> purchases = [];
  final Set<String> completedTokens = {};
  Future<void> Function(String productId, String purchaseIdentity)? onPurchase;

  @override
  List<PurchaseDetails> getActiveSubscriptions() => purchases;

  @override
  Future<List<ProductDetails>> loadProducts(Set<String> productIds) async => [
    for (final id in productIds)
      ProductDetails(
        id: id,
        title: id,
        description: id,
        price: '\$1.00',
        rawPrice: 1,
        currencyCode: 'USD',
      ),
  ];

  @override
  Future<PurchaseDetails?> purchaseProduct(
    String productId,
    String userId,
    bool isConsumable, {
    String? attemptId,
    ProductDetails? displayedOffer,
  }) async {
    await onPurchase?.call(productId, attemptId ?? userId);
    return null;
  }

  @override
  Future<void> completeSyncedPurchases({
    Set<String> appleTransactionIds = const <String>{},
  }) async => completedTokens.addAll(appleTransactionIds);
}

void main() {
  late IOClient client;
  late ApiClient api;
  late AuthRepository auth;
  late _PhoneStore store;
  late FakeAppleStoreKit2Client storeKit;
  late SubscriptionSyncService sync;
  late SubscriptionRepository subscriptions;

  Future<dynamic> control(
    String operation, [
    Map<String, dynamic>? body,
  ]) async {
    final http.Response answer = await client.post(
      Uri.parse('$_controlUrl/$operation'),
      body: jsonEncode(body ?? {}),
    );
    expect(answer.statusCode, 200, reason: answer.body);
    return jsonDecode(answer.body);
  }

  /// Stripe's payment sheet: the customer confirms, Stripe tells the backend.
  Future<dynamic> confirmOnPhone(MethodCall call) async {
    if (call.method == 'initialise') return true;
    final secret = (call.arguments as Map)['paymentIntentClientSecret'];
    await control('stripe/confirm', {'clientSecret': secret});
    return {
      'paymentIntent': {
        'id': 'pi',
        'amount': 1,
        'created': '1710000000',
        'currency': 'USD',
        'status': 'Succeeded',
        'clientSecret': secret,
        'livemode': false,
        'captureMethod': 'Automatic',
        'confirmationMethod': 'Automatic',
      },
    };
  }

  void useServices() {
    AppleStoreKit2Client.setInstance(storeKit);
    sync = SubscriptionSyncService.test(
      apiClient: api,
      iapService: store,
      appleStoreKit2Client: storeKit,
    )..setSubscriptionProductIds({'sub.monthly', 'sub.annual'});
    subscriptions = SubscriptionRepository(
      apiClient: api,
      iapService: store,
      syncService: sync,
    );
  }

  setUp(() {
    TestWidgetsFlutterBinding.ensureInitialized();
    HttpOverrides.global = null; // Flutter tests answer every request with 400.
    debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
    PackageInfo.setMockInitialValues(
      appName: 'app',
      packageName: 'com.audit.app',
      version: '1',
      buildNumber: '1',
      buildSignature: '',
    );
    client = IOClient(HttpClient());
    api = ApiClient(baseUrl: _apiUrl, httpClient: client);
    auth = AuthRepository(apiClient: api, httpClient: client);
    api.setTokenRefreshCallback(auth.refreshSession);
    store = _PhoneStore()..available = true;
    storeKit = FakeAppleStoreKit2Client();
    StripeService().resetForTests();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_stripeChannel, confirmOnPhone);
    useServices();
  });

  tearDown(() {
    debugDefaultTargetPlatformOverride = null;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_stripeChannel, null);
  });

  Future<Map<String, dynamic>> signInNewCustomer([
    String card = 'pm_ok',
  ]) async {
    final account = Map<String, dynamic>.from(
      await control('customer', {'card': card}) as Map,
    );
    await auth.login(account['email'] as String, account['password'] as String);
    return account;
  }

  Future<List<String?>> entitledPlans() async => [
    for (final subscription in await subscriptions.getUserSubscriptions())
      if (subscription.isEntitled) subscription.plan?.id,
  ];

  Future<int> credits(Map<String, dynamic> account) =>
      ProductRepository(apiClient: api).getUserCredits(account['id'] as String);

  var sequence = 0;
  String newId() =>
      'phone-${DateTime.now().microsecondsSinceEpoch}-${sequence++}';

  /// Puts a transaction on the phone. [isKnown]: the App Store answers for it.
  Future<String> appleTransaction(
    String productId,
    String owner, {
    bool isKnown = true,
  }) async {
    final id = newId();
    storeKit.unfinished.add(
      AppleStoreKit2Transaction(
        transactionId: id,
        originalTransactionId: id,
        productId: productId,
        appAccountToken: owner,
      ),
    );
    if (isKnown) await tellAppStore(control, id, productId, owner);
    return id;
  }

  PurchaseDetails googlePurchase(String productId, String token) =>
      PurchaseDetails(
        purchaseID: token,
        productID: productId,
        verificationData: PurchaseVerificationData(
          localVerificationData: '',
          serverVerificationData: token,
          source: 'google_play',
        ),
        transactionDate: null,
        status: PurchaseStatus.purchased,
      );

  group('ecosystem', () {
    test('Stripe: subscribe on the phone, cancel, still paid for', () async {
      final account = await signInNewCustomer();
      expect(await StripeService().initialize('pk_test_ecosystem'), isTrue);
      await subscriptions.createSubscription(
        userId: account['id'] as String,
        planId: 'sub.monthly',
        paymentMethodId: account['card'] as String,
        paymentMethodType: PaymentMethodType.stripe,
      );
      expect(await entitledPlans(), ['sub.monthly']);

      final created = (await subscriptions.getUserSubscriptions()).single;
      expect(
        (await subscriptions.cancelSubscription(created.id)).isEntitled,
        isTrue,
      );
      await control('stripe/subscription', {
        'userId': account['id'],
        'event': 'ended',
      });
      expect(await entitledPlans(), isEmpty);
    });

    test(
      'Stripe: retry a confirmed card whose attachment response was lost',
      () async {
        final account = await signInNewCustomer();
        final userId = account['id'] as String;
        final card = 'pm_${userId.replaceAll('-', '')}';
        var confirmations = 0;
        final attempts = <String>[];
        final fault = MockClient((request) async {
          final forwarded = http.Request(request.method, request.url)
            ..headers.addAll(request.headers)
            ..bodyBytes = request.bodyBytes;
          final response = await http.Response.fromStream(
            await client.send(forwarded),
          );
          if (request.url.path.contains('/add-payment-method')) {
            expect(response.statusCode, 201);
            attempts.add(
              (jsonDecode(request.body) as Map)['paymentMethodId'] as String,
            );
            if (attempts.length == 1)
              return http.Response(
                '{"error":"Attachment response interrupted"}',
                503,
              );
          }
          return response;
        });
        addTearDown(fault.close);
        final repository = SubscriptionRepository(
          apiClient: ApiClient(baseUrl: _apiUrl, httpClient: fault),
          stripePublishableKey: 'pk_test_ecosystem',
        );
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(_stripeChannel, (call) async {
              if (call.method == 'initialise') return true;
              expect(call.method, 'confirmSetupIntent');
              confirmations++;
              final secret = (call.arguments as Map)['setupIntentClientSecret'];
              expect(secret, startsWith('seti_'));
              return {
                'setupIntent': {
                  'id': 'seti_fixture',
                  'status': 'succeeded',
                  'livemode': false,
                  'clientSecret': secret,
                  'paymentMethodId': card,
                  'usage': 'off_session',
                  'paymentMethodTypes': ['Card'],
                },
              };
            });
        await expectLater(
          repository.addPaymentMethodWithUI(userId: userId),
          throwsA(
            isA<ApiException>().having(
              (error) => error.code,
              'code',
              SubscriptionRepository.retryCardAttachmentCode,
            ),
          ),
        );
        expect(
          await repository.addPaymentMethodWithUI(userId: userId),
          isA<PaymentMethod>().having(
            (method) => method.stripePaymentMethodId,
            'Stripe method',
            card,
          ),
        );
        expect(confirmations, 1);
        expect(attempts, [card, card]);
        expect(
          (await repository.getUserPaymentMethods(
            userId,
          )).where((method) => method.stripePaymentMethodId == card),
          hasLength(1),
        );
      },
    );

    test('Stripe: credits with 3-D Secure, then a refund', () async {
      final account = await signInNewCustomer('pm_3ds');
      await StripeService().initialize('pk_test_ecosystem');
      final missingListing = FakeIAPService()..available = true;
      final products = ProductRepository(
        apiClient: api,
        iapService: missingListing,
        stripePublishableKey: 'pk_test_ecosystem',
      );
      final product = (await products.getProducts()).firstWhere(
        (product) => product.id == 'credits',
      );
      expect(product.iapProductId, isNotNull);
      expect(product.iapProductDetails, isNull);
      expect(product.canPurchase, isTrue);
      await products.purchaseProduct(
        userId: account['id'] as String,
        product: product,
      );
      expect(missingListing.purchaseProductCallCount, 0);
      expect(await credits(account), 10);
      await control('stripe/refund', {'userId': account['id']});
      expect(await credits(account), 0);
    });

    test('App Store: subscribe, finish the transaction, refund', () async {
      final account = await signInNewCustomer();
      final plan = (await subscriptions.getSubscriptionPlans()).firstWhere(
        (plan) => plan.id == 'sub.monthly',
      );
      late String id;
      store.onPurchase = (productId, checkoutIdentity) async {
        expect(checkoutIdentity, isNot(account['id']));
        id = await appleTransaction(productId, checkoutIdentity);
        store.nextPurchaseUpdate = buildPurchase(
          productId: productId,
          purchaseId: id,
        );
      };
      await subscriptions.createSubscription(
        userId: account['id'] as String,
        planId: 'sub.monthly',
        paymentMethodId: '',
        paymentMethodType: PaymentMethodType.iap,
        offerRevision: plan.offerRevision,
      );
      expect(await entitledPlans(), ['sub.monthly']);
      expect(storeKit.finishedIds, [id]);

      await control('store/apple-notify', {
        'type': 'REFUND',
        'transaction': {
          'transactionId': id,
          'originalTransactionId': id,
          'productId': 'sub.monthly',
          'type': 'Auto-Renewable Subscription',
          'purchaseDate': DateTime.now().millisecondsSinceEpoch - 1000,
          'revocationDate': DateTime.now().millisecondsSinceEpoch,
        },
      });
      expect(await entitledPlans(), isEmpty);
    });

    test(
      'App Store: a purchase stays unfinished until it is verified',
      () async {
        final account = await signInNewCustomer();
        final owner = account['id'] as String;
        final id = await appleTransaction('credits', owner, isKnown: false);
        await expectLater(
          sync.recoverOwnedPurchase('credits'),
          throwsA(isA<PurchaseNotCompleted>()),
        );
        expect(storeKit.finishedIds, isEmpty);
        expect(await credits(account), 0);

        await tellAppStore(control, id, 'credits', owner);
        await sync.syncSubscriptions();
        await sync.syncSubscriptions();
        expect(storeKit.finishedIds, contains(id));
        expect(await credits(account), 10);
      },
    );

    test('App Store: the purchase of another account is not taken', () async {
      final owner = await signInNewCustomer();
      await appleTransaction('sub.monthly', owner['id'] as String);
      await sync.syncSubscriptions();
      storeKit.finishedIds.clear();

      await signInNewCustomer();
      await expectLater(
        subscriptions.restorePurchases('x'),
        throwsA(
          isA<PurchaseNotCompleted>().having(
            (error) => error.message,
            'message',
            contains('another account'),
          ),
        ),
      );
      expect(storeKit.finishedIds, isEmpty);
      expect(await entitledPlans(), isEmpty);
    });

    test('Google Play: subscription and credits, granted once', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      final account = await signInNewCustomer();
      await sync.initialize();
      final (subscription, pack) = (newId(), newId());
      await control('store/google', {
        'token': subscription,
        'userId': account['id'],
      });
      store.purchases.add(googlePurchase('sub.monthly', subscription));
      store.onPurchase = (productId, checkoutIdentity) async {
        expect(checkoutIdentity, isNot(account['id']));
        await control('store/google', {
          'token': pack,
          'userId': account['id'],
          'obfuscatedExternalProfileId': checkoutIdentity,
          'kind': 'product',
        });
        final purchase = googlePurchase(productId, pack);
        store.purchases.add(purchase);
        store.nextPurchaseUpdate = purchase;
      };
      final products = ProductRepository(
        apiClient: api,
        iapService: store,
        syncService: sync,
      );
      final product = (await products.getProducts()).firstWhere(
        (product) => product.id == 'credits',
      );
      await products.purchaseProduct(
        userId: account['id'] as String,
        product: product,
      );
      await sync.syncSubscriptions();
      expect(store.completedTokens, isEmpty);
      expect(await entitledPlans(), ['sub.monthly']);
      expect(await credits(account), 10);
    });

    test('deleting the account names the store that still bills', () async {
      final account = await signInNewCustomer();
      await appleTransaction('sub.monthly', account['id'] as String);
      await sync.syncSubscriptions();
      expect(
        await auth.deleteAccount(
          account['id'] as String,
          password: account['password'] as String,
        ),
        ['APPLE'],
      );
    });
  }, skip: _apiUrl.isEmpty ? 'ECO_API_URL is not set' : false);
}

Future<void> tellAppStore(
  Future<dynamic> Function(String, [Map<String, dynamic>?]) control,
  String id,
  String productId,
  String owner,
) => control('store/apple', {
  'transactionId': id,
  'productId': productId,
  'appAccountToken': owner,
  if (productId.startsWith('sub.')) ...{
    'startDate': DateTime.now().millisecondsSinceEpoch - 1000,
    'expiresDate': DateTime.now()
        .add(const Duration(days: 30))
        .millisecondsSinceEpoch,
  },
});
