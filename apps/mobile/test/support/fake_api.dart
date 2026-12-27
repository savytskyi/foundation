import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

/// A server for tests that need the real networking code. [answers] maps
/// `METHOD /path` to a JSON value or an [http.Response]; it may change while a
/// test runs. An answer waits for its [gates] entry.
class FakeApi {
  final Map<String, Object?> answers;
  final Map<String, Completer<void>> gates = {};
  final List<String> requests = [];

  /// Without a network every request fails.
  bool isOnline = true;

  FakeApi(this.answers);

  late final http.Client httpClient = MockClient(_answer);

  late final ApiClient client = ApiClient(
    baseUrl: 'https://api.test',
    httpClient: httpClient,
  );

  Completer<void> hold(String request) => gates[request] = Completer<void>();

  Future<http.Response> _answer(http.Request request) async {
    final path = request.url.path.replaceFirst(RegExp(r'/$'), '');
    final key = '${request.method} $path';
    requests.add(key);
    await gates[key]?.future;
    if (!isOnline) throw http.ClientException('No network');

    final answer = answers[key];
    if (answer is http.Response) return answer;
    if (!answers.containsKey(key)) {
      return http.Response('{"error":"No answer for $key"}', 404);
    }
    return http.Response(
      jsonEncode(answer),
      200,
      headers: {'content-type': 'application/json; charset=utf-8'},
    );
  }
}

/// Flutter's test font draws every letter as a wide square. Layout tests need
/// the letters that users see.
Future<void> loadRoboto() async {
  final fonts =
      '${Platform.environment['FLUTTER_ROOT']}/bin/cache/artifacts/material_fonts';
  final loader = FontLoader('Roboto');
  for (final style in ['Regular', 'Medium', 'Bold']) {
    final bytes = File('$fonts/Roboto-$style.ttf').readAsBytesSync();
    loader.addFont(Future.value(ByteData.sublistView(bytes)));
  }
  await loader.load();
}

const testDate = '2030-01-01T00:00:00.000Z';

const testUserJson = {
  'id': 'u1',
  'name': 'Ann',
  'email': 'ann@example.com',
  'emailVerified': true,
};

const testSubscriptionJson = {
  'id': 's1',
  'userId': 'u1',
  'status': 'ACTIVE',
  'isEntitled': true,
  'provider': 'STRIPE',
  'currentPeriodStart': testDate,
  'currentPeriodEnd': testDate,
  'createdAt': testDate,
};

Map<String, Object?> testCardJson(String id) => {
  'id': id,
  'userId': 'u1',
  'brand': 'visa',
  'last4': '4242',
  'expMonth': 1,
  'expYear': 2031,
};

/// What the server says about a signed-in user.
Map<String, Object?> accountAnswers() => {
  'GET /api/users/me': testUserJson,
  'GET /api/subscriptions/user-subscriptions': [testSubscriptionJson],
  'GET /api/subscriptions/plans': <Object>[],
  'GET /api/payments/payment-methods': [testCardJson('c1')],
  'GET /api/products': <Object>[],
  'GET /api/users/credits': {'credits': 5},
  'GET /api/users/premium-pack': {'hasPremiumPack': true},
};

/// Lets everything that does not wait for a gate finish.
Future<void> settle() => Future<void>.delayed(const Duration(milliseconds: 60));
