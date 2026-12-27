// Answers that are not what the API sends must be errors. Read as "nothing",
// they would tell a paying customer that they have no subscription.
import 'package:flutter_app/repositories/chat_repository.dart';
import 'package:flutter_app/repositories/product_repository.dart';
import 'package:flutter_app/repositories/settings_repository.dart';
import 'package:flutter_app/repositories/subscription_repository.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

final _loads = <String, Future<Object?> Function(ApiClient)>{
  'subscriptions': (api) =>
      SubscriptionRepository(apiClient: api).getUserSubscriptions(),
  'plans': (api) =>
      SubscriptionRepository(apiClient: api).getSubscriptionPlans(),
  'cards': (api) =>
      SubscriptionRepository(apiClient: api).getUserPaymentMethods('u1'),
  'products': (api) => ProductRepository(apiClient: api).getProducts(),
  'credits': (api) => ProductRepository(apiClient: api).getUserCredits('u1'),
  'premium pack': (api) =>
      ProductRepository(apiClient: api).hasUserPurchasedPremiumPack('u1'),
  'FAQs': (api) => SettingsRepository(apiClient: api).getFAQs(),
  'chat rooms': (api) => ChatRepository(apiClient: api).getRooms(),
  'chat messages': (api) => ChatRepository(apiClient: api).getMessages('r1'),
};

ApiClient _answering(String body) => ApiClient(
  baseUrl: 'https://api.test',
  httpClient: MockClient((_) async => http.Response(body, 200)),
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  final answers = {
    'the sign-in page of a public Wi-Fi': '<html>Welcome</html>',
    'an object of another kind': '{"unexpected": true}',
    'an empty answer': '',
  };
  for (final MapEntry(key: name, value: load) in _loads.entries) {
    for (final MapEntry(key: answerName, value: body) in answers.entries) {
      test('$name: $answerName is an error', () async {
        await expectLater(load(_answering(body)), throwsA(anything));
      });
    }
  }

  test('the user is not shown a Dart type error', () async {
    final repository = SubscriptionRepository(
      apiClient: _answering('[{"id": "s1"}]'),
    );

    await expectLater(
      repository.getUserSubscriptions(),
      throwsA(
        isA<ApiException>().having(
          describeError,
          'message',
          allOf(isNot(contains('subtype')), contains('unexpected answer')),
        ),
      ),
    );
  });

  test('a success without a body is fine', () async {
    expect(await _answering('').post('/api/anything'), isNull);
  });
}
