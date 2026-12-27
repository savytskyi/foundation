// The app's own networking against a running backend. Skipped by default:
//
//   cd apps/api && PORT=3100 npm run sandbox
//   flutter test test/sandbox_test.dart --dart-define=SANDBOX_URL=http://localhost:3100
//
// The sandbox simulates Stripe, SMS and e-mail. Restart it between runs.
import 'dart:io';

import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/repositories/product_repository.dart';
import 'package:flutter_app/repositories/settings_repository.dart';
import 'package:flutter_app/repositories/subscription_repository.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/io_client.dart';

import 'support/session.dart';

const _url = String.fromEnvironment('SANDBOX_URL');
const _password = 'sandbox-password';
const _turnstileToken = 'test-turnstile-token';

void main() {
  late ApiClient api;
  late AuthRepository auth;

  setUp(() {
    HttpOverrides.global = null; // Flutter tests answer every request with 400.
    final client = IOClient(HttpClient());
    api = ApiClient(baseUrl: _url, httpClient: client);
    auth = AuthRepository(apiClient: api, httpClient: client);
    api.setTokenRefreshCallback(auth.refreshSession);
  });

  Matcher apiError(int status, {String? code}) => isA<ApiException>()
      .having((error) => error.statusCode, 'statusCode', status)
      .having((error) => error.code, 'code', code ?? anything);

  group('sandbox', () {
    test('register, edit, delete', () async {
      final email = 'ada-${DateTime.now().microsecondsSinceEpoch}@example.com';
      final user = await auth.register(
        name: 'Ada',
        email: email,
        password: 'password-1',
      );
      expect(user.email, email);

      final settings = SettingsRepository(apiClient: api);
      final edited = await auth.updateProfile(userId: user.id, name: 'Ada L.');
      expect(edited.name, 'Ada L.');
      await settings.submitSupportRequest(
        title: 'Question',
        email: '',
        description: 'Does this work without an e-mail address?',
      );

      await expectLater(
        auth.deleteAccount(user.id, password: 'wrong-password'),
        throwsA(isA<ApiException>()),
      );
      expect(await storedSession(), isNotNull);
      expect(await auth.deleteAccount(user.id, password: 'password-1'), []);
      await expectLater(
        auth.login(email, 'password-1'),
        throwsA(isA<ApiException>()),
      );
    });

    test('an expired access token is renewed, a revoked one ends', () async {
      await auth.login('customer@example.com', _password);
      final first = (await storedSession())!;
      await storeSession(
        access: 'expired',
        refresh: first.refresh,
        user: first.user,
      );
      final subscriptions = SubscriptionRepository(apiClient: api);
      // At the same time: one refresh has to serve all of them.
      await Future.wait([
        subscriptions.getUserSubscriptions(),
        subscriptions.getUserPaymentMethods(first.user!.id),
        auth.getCurrentUser(),
      ]);
      final renewed = (await storedSession())!;
      expect(renewed.access, isNot('expired'));

      await auth.logout();
      expect(await storedSession(), isNull);
      await storeSession(
        access: 'expired',
        refresh: renewed.refresh,
        user: first.user,
      );
      expect(await auth.refreshSession(), SessionRefreshResult.rejected);
    });

    test('phone sign-in', () async {
      const phone = '+14155550123';
      await auth.requestPhoneLogin(phone, turnstileToken: _turnstileToken);
      await expectLater(
        auth.verifyPhoneLogin(phone, '000000'),
        throwsA(isA<ApiException>()),
      );
      final user = await auth.verifyPhoneLogin(phone, '123456', name: 'Grace');
      expect(user.phoneNumber, phone);
    });

    test('subscribe and cancel with a simulated card', () async {
      final user = await auth.login('customer@example.com', _password);
      final subscriptions = SubscriptionRepository(apiClient: api);
      final cards = await subscriptions.getUserPaymentMethods(user.id);
      final plan = (await subscriptions.getSubscriptionPlans()).singleWhere(
        (plan) =>
            plan.id == 'sub.monthly' &&
            plan.stripePriceId == 'price_sub.monthly',
      );
      await subscriptions.createSubscription(
        userId: user.id,
        planId: plan.id,
        paymentMethodId: cards.single.stripePaymentMethodId!,
        paymentMethodType: PaymentMethodType.stripe,
      );
      final created = (await subscriptions.getUserSubscriptions()).single;
      expect(created.isEntitled, isTrue);

      final canceled = await subscriptions.cancelSubscription(created.id);
      expect(canceled.isEntitled, isTrue, reason: 'paid until the period ends');
    });

    test('products and FAQ', () async {
      await auth.login('customer@example.com', _password);
      expect(await ProductRepository(apiClient: api).getProducts(), isNotEmpty);
      expect(await SettingsRepository(apiClient: api).getFAQs(), isNotEmpty);
    });

    test('a wrong password shows the message of the server', () async {
      await expectLater(
        auth.login('customer@example.com', 'wrong-password'),
        throwsA(apiError(401)),
      );
    });
  }, skip: _url.isEmpty ? 'SANDBOX_URL is not set' : false);
}
