import 'package:flutter_app/repositories/settings_repository.dart';
// Checks that the app sends what the backend accepts. The backend posts the
// same fixtures to the real API (contract.integration.test.ts).
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_app/models/consent_model.dart';
import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/models/product_model.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/repositories/product_repository.dart';
import 'package:flutter_app/repositories/subscription_repository.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/consent_service.dart';
import 'package:flutter_app/services/iap/apple_storekit2_transaction.dart';
import 'package:flutter_app/services/subscription_sync_service.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:in_app_purchase/in_app_purchase.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'support/iap_fakes.dart';
import 'support/session.dart';

final _contract =
    jsonDecode(
          File(
            '../../packages/contracts/client-contract.json',
          ).readAsStringSync(),
        )
        as Map<String, dynamic>;

Map<String, dynamic> _entry(String name) =>
    (_contract['requests'] as Map<String, dynamic>)[name]
        as Map<String, dynamic>;

class _StripeProductRepository extends ProductRepository {
  _StripeProductRepository({required super.apiClient});

  @override
  bool get isIAPAvailable => false;

  @override
  bool get isStripeAvailable => true;

  @override
  Future<void> handleStripeNextAction(String clientSecret) async {}
}

class _AndroidPurchases extends FakeIAPService {
  @override
  bool get isAvailable => true;

  @override
  List<PurchaseDetails> getActiveSubscriptions() => [
    _googlePurchase('sub.monthly', 'gt'),
    _googlePurchase('credits', 'gp'),
  ];
}

PurchaseDetails _googlePurchase(String productId, String token) =>
    PurchaseDetails(
      productID: productId,
      verificationData: PurchaseVerificationData(
        localVerificationData: '',
        serverVerificationData: token,
        source: 'google_play',
      ),
      transactionDate: null,
      status: PurchaseStatus.purchased,
    );

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  final now = DateTime.utc(2026).toIso8601String();
  final fixtures =
      jsonDecode(
            File(
              '../../packages/contracts/response-fixtures.json',
            ).readAsStringSync(),
          )
          as Map<String, dynamic>;
  final subscription = fixtures['stripeSubscription']['subscription'];
  final session = fixtures['mobileSession'];
  final responses = <String, Object?>{
    'customerProducts': fixtures['customerProducts'],
    'subscriptionDetail': fixtures['subscriptionDetail'],
    'addPaymentMethod': fixtures['defaultPaymentMethod'],
    'setDefaultPaymentMethod': fixtures['defaultPaymentMethod'],
    'submitSupport': fixtures['supportRequest'],
    'disconnectGoogle': {'message': 'Disconnected', 'user': session['user']},
    'register': session,
    'login': session,
    'appleSignIn': session,
    'googleSignIn': session,
    'phoneVerify': session,
    'refresh': {'access': 'new-access', 'refresh': 'new-refresh'},
    'phoneRequest': {'message': 'sent', 'expiresAt': now},
    'updateConsent': {
      'consent': {'analytics': true, 'marketing': false},
    },
    'deleteAccount': {
      'message': 'deleted',
      'activeStoreSubscriptions': ['APPLE'],
    },
    'purchaseWithStripe': fixtures['stripePurchase'],
    'finalizeStripePurchase': fixtures['finalizedPurchase'],
    'createStripeSubscription': fixtures['stripeSubscription'],
    'cancelSubscription': subscription,
    'syncApple': fixtures['iapSync'],
    'syncGoogle': {
      'subscriptions': [subscription],
      'iapSync': {
        'appleTransactionIds': <String>[],
        'googlePurchaseTokens': ['gt', 'gp'],
        'failures': <Object>[],
      },
    },
  };

  late List<http.Request> sent;
  late ApiClient api;
  late AuthRepository auth;
  late String syncEntry;

  String withoutSlash(String path) => path.replaceFirst(RegExp(r'/$'), '');
  String resolvedPath(String name) => (_entry(name)['path'] as String)
      .replaceFirst(':subscriptionId', subscription['id'] as String);

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    sent = [];
    syncEntry = 'syncApple';
    final client = MockClient((request) async {
      final path = withoutSlash(request.url.path);
      if (path == '/api/payments/payment-methods') {
        return http.Response(
          jsonEncode([
            {'id': 'pm', 'userId': 'u', 'stripePaymentMethodId': 'pm_u'},
          ]),
          200,
        );
      }
      sent.add(request);
      final name = path.endsWith('sync-iap-subscriptions')
          ? syncEntry
          : (_contract['requests'] as Map<String, dynamic>).keys.firstWhere(
              (name) =>
                  resolvedPath(name) == path &&
                  _entry(name)['method'] == request.method,
              orElse: () => fail('${request.method} $path not in contract'),
            );
      final body = responses[name];
      return http.Response(
        body == null ? '' : jsonEncode(body),
        _entry(name)['status'] as int,
      );
    });
    api = ApiClient(baseUrl: 'http://api.test', httpClient: client);
    auth = AuthRepository(apiClient: api, httpClient: client);
  });

  void expectSent(String name) {
    final entry = _entry(name);
    final request = sent.singleWhere(
      (request) =>
          withoutSlash(request.url.path) == resolvedPath(name) &&
          request.method == entry['method'],
    );
    final body = request.body.isEmpty
        ? <String, dynamic>{}
        : jsonDecode(request.body) as Map<String, dynamic>;
    final expected = Map<String, dynamic>.of(
      (entry['body'] as Map<String, dynamic>?) ?? const {},
    );
    if (expected.remove('requestId') != null) {
      expect(
        body.remove('requestId'),
        matches(
          RegExp(
            r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-'
            r'[0-9a-f]{12}$',
          ),
        ),
      );
    }
    expect(body, expected, reason: name);
    if (entry['auth'] == true) {
      expect(request.headers['authorization'], 'Bearer access_token');
    }
  }

  test(
    'decodes the catalog and a subscription with an unknown period',
    () async {
      await storeSession();
      final catalog = await ProductRepository(apiClient: api).getProducts();
      expectSent('customerProducts');
      expect(catalog.single.id, 'credits');
      expect(catalog.single.creditAmount, 10);
      expect(catalog.single.stripeProductId, 'credits');

      final detail = await SubscriptionRepository(
        apiClient: api,
      ).getSubscriptionDetails(subscription['id'] as String);
      expectSent('subscriptionDetail');
      expect(detail.currentPeriodStart, isNull);
      expect(detail.currentPeriodEnd, isNull);
      expect(detail.isEntitled, isFalse);
      expect(detail.stripeSubscriptionId, 'sub_test');
      expect(detail.createdAt, DateTime.utc(2026));
    },
  );

  test('sign-in requests match the contract', () async {
    await auth.register(
      name: 'Ada',
      email: 'ada@example.com',
      password: 'password-1',
    );
    expectSent('register');
    final user = await auth.login('ada@example.com', 'password-1');
    expect(user.id, 'u');
    expect(user.email, isNull);
    expectSent('login');
    await auth.loginWithApple(
      '<identityToken>',
      nonce: '0123456789abcdef0123456789abcdef',
      name: 'Ada',
    );
    expectSent('appleSignIn');
    await auth.loginWithGoogle('<idToken>');
    expectSent('googleSignIn');
    await auth.requestPhoneLogin(
      '+15005550006',
      turnstileToken: '<turnstileToken>',
    );
    expectSent('phoneRequest');
    await auth.verifyPhoneLogin('+15005550006', '123456');
    expectSent('phoneVerify');
    expect((await storedSession())?.access, 'new-access');
  });

  test('session requests match the contract', () async {
    await storeSession(refresh: '<refresh>');
    await auth.logout();
    await Future<void>.delayed(Duration.zero);
    expectSent('logout');

    await storeSession(refresh: '<refresh>');
    expect(await auth.refreshSession(), SessionRefreshResult.refreshed);
    expectSent('refresh');
    expect((await storedSession())?.refresh, 'new-refresh');
  });

  test('account deletion matches the contract', () async {
    await storeSession(
      user: User(id: 'u', name: 'Ada'),
    );
    expect(await auth.deleteAccount('u', password: 'password-1'), ['APPLE']);
    expectSent('deleteAccount');
  });

  test('a privacy choice matches the contract', () async {
    final user = User(id: 'u', name: 'Ada');
    await storeSession(user: user);
    ConsentService().resetForTests(isAvailable: true);
    final isSaved = await ConsentService().save(
      const Consent(analytics: true),
      user: user,
      apiClient: api,
    );
    expect(isSaved, isTrue);
    expectSent('updateConsent');
  });

  test('payment changes and account support match the contract', () async {
    await storeSession();
    final billing = SubscriptionRepository(apiClient: api);
    final method = await billing.addPaymentMethod(
      userId: 'u',
      paymentMethodId: 'pm_new',
      isDefault: true,
    );
    expect(method.isDefault, isTrue);
    expect(method.stripePaymentMethodId, 'pm_u');
    await billing.setDefaultPaymentMethod(method.id);
    final settings = SettingsRepository(apiClient: api);
    expect((await settings.disconnectSocialAccount('google')).id, 'u');
    await settings.submitSupportRequest(
      title: 'Account help',
      description: 'I need help with my account.',
    );
    for (final name in [
      'addPaymentMethod',
      'setDefaultPaymentMethod',
      'disconnectGoogle',
      'submitSupport',
    ]) {
      expectSent(name);
    }
  });

  test('Stripe requests match the contract', () async {
    await storeSession();
    await _StripeProductRepository(apiClient: api).purchaseProduct(
      userId: 'u',
      product: Product(
        id: 'credits',
        name: 'Credits',
        description: '',
        priceCents: 100,
        currency: 'USD',
        isConsumable: true,
        value: 1,
        stripeProductId: 'credits',
      ),
    );
    expectSent('purchaseWithStripe');
    expectSent('finalizeStripePurchase');

    final repository = SubscriptionRepository(
      apiClient: api,
      iapService: FakeIAPService(),
      syncService: FakeSubscriptionSyncService(),
    );
    await repository.createSubscription(
      userId: 'u',
      planId: 'sub.monthly',
      paymentMethodId: 'pm_u',
      paymentMethodType: PaymentMethodType.stripe,
    );
    expectSent('createStripeSubscription');
    await repository.cancelSubscription('<subscriptionId>');
    expectSent('cancelSubscription');
  });

  test(
    'preserves the machine-readable retry code from a purchase conflict',
    () async {
      await storeSession();
      final client = ApiClient(
        baseUrl: 'http://api.test',
        httpClient: MockClient(
          (_) async =>
              http.Response(jsonEncode(fixtures['retryableConflict']), 409),
        ),
      );
      await expectLater(
        client.post('/api/products/purchase-with-stripe'),
        throwsA(
          isA<ApiException>()
              .having((error) => error.statusCode, 'status', 409)
              .having((error) => error.code, 'code', 'REQUEST_IN_PROGRESS'),
        ),
      );
    },
  );

  group('store purchases match the contract', () {
    tearDown(() => debugDefaultTargetPlatformOverride = null);

    test('Apple', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      await storeSession();
      final store = FakeAppleStoreKit2Client()
        ..transactions = [
          for (final (id, productId) in [
            ('2000', 'sub.monthly'),
            ('9', 'credits'),
          ])
            AppleStoreKit2Transaction(
              transactionId: id,
              originalTransactionId: id,
              productId: productId,
            ),
        ];
      final sync = SubscriptionSyncService.test(
        apiClient: api,
        iapService: FakeIAPService()..available = true,
        appleStoreKit2Client: store,
      )..setSubscriptionProductIds(['sub.monthly']);

      final subscriptions = await sync.syncSubscriptions();
      expect(subscriptions.single.plan?.id, 'sub.monthly');
      expect(subscriptions.single.isEntitled, isTrue);
      expectSent('syncApple');
    });

    test('Google', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      syncEntry = 'syncGoogle';
      PackageInfo.setMockInitialValues(
        appName: 'App',
        packageName: 'com.audit.app',
        version: '1.0.0',
        buildNumber: '1',
        buildSignature: '',
      );
      await storeSession();
      final sync = SubscriptionSyncService.test(
        apiClient: api,
        iapService: _AndroidPurchases(),
        appleStoreKit2Client: FakeAppleStoreKit2Client(),
      );
      await sync.initialize();
      sync.setSubscriptionProductIds(['sub.monthly']);

      await sync.syncSubscriptions();
      expectSent('syncGoogle');
    });
  });
}
