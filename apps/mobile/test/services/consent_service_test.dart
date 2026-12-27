import 'package:flutter_app/config/privacy_tools.dart';
// Whose choice counts, and what reaches the server, with the real repository
// and networking code.
import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/models/consent_model.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/attribution_service.dart';
import 'package:flutter_app/services/consent_service.dart';
import 'package:flutter_app/utils/app_analytics.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../support/fake_api.dart' show settle;
import '../support/session.dart';

const _on = Consent(analytics: true, marketing: true);
const _off = Consent();
const _analytics = Consent(analytics: true);
const _marketing = Consent(marketing: true);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  final service = ConsentService();
  final requests = <http.Request>[];
  late Map<String, Object?> users;
  late int consentStatus;
  Completer<void>? consentGate;
  late ApiClient api;
  late AuthRepository repository;
  late AuthBloc bloc;

  Iterable<http.Request> to(String path) =>
      requests.where((request) => request.url.path.startsWith(path));
  List<Object?> uploads() => [
    for (final request in to('/api/users/consent')) jsonDecode(request.body),
  ];
  Map<String, dynamic> bodyOf(String path) =>
      jsonDecode(to(path).single.body) as Map<String, dynamic>;
  Future<Map<String, dynamic>?> storedChoice() async {
    final prefs = await SharedPreferences.getInstance();
    final stored = prefs.getString(ConsentService.storageKey);
    return stored == null ? null : jsonDecode(stored) as Map<String, dynamic>;
  }

  User userWith(Consent? consent, {String id = 'u1'}) =>
      User(id: id, name: 'Ann', consent: consent);

  setUp(() async {
    debugDefaultTargetPlatformOverride = TargetPlatform.linux;
    requests.clear();
    users = {'ann': userWith(null).toJson()};
    consentStatus = 200;
    consentGate = null;
    await AttributionService().resetForTesting();
    AppAnalytics().resetForTests();
    configurePrivacyTools();
    service.resetForTests(isAvailable: true);

    final client = MockClient((request) async {
      requests.add(request);
      final path = request.url.path;
      if (path.startsWith('/api/users/consent')) {
        await consentGate?.future;
        return http.Response('{}', consentStatus);
      }
      if (path.startsWith('/api/auth/logout')) return http.Response('', 200);
      if (path.startsWith('/api/auth/')) {
        final body = jsonDecode(request.body) as Map;
        final name = '${body['email'] ?? 'ann'}';
        return http.Response(
          jsonEncode({
            'access': 'access-$name',
            'refresh': 'refresh-$name',
            'user': users[name],
          }),
          200,
        );
      }
      return http.Response('{}', 200);
    });
    api = ApiClient(baseUrl: 'https://api.test', httpClient: client);
    repository = AuthRepository(apiClient: api, httpClient: client);
    bloc = AuthBloc(authRepository: repository);
  });

  tearDown(() async {
    await bloc.close();
    debugDefaultTargetPlatformOverride = null;
  });

  Future<void> signIn([String name = 'ann']) async {
    bloc.add(LoginEvent(email: name, password: 'password'));
    await settle();
  }

  test('nothing is allowed, stored or sent before a choice', () async {
    await service.initialize();
    await AttributionService().captureUri(Uri.parse('https://a.test/?gclid=1'));
    await signIn();

    expect(service.analytics || service.marketing, isFalse);
    final prefs = await SharedPreferences.getInstance();
    expect(
      prefs.getKeys().where((key) => RegExp('attr|privacy').hasMatch(key)),
      isEmpty,
    );
    expect(to('/api/users/'), isEmpty);
    expect(bodyOf('/api/auth/login').keys, ['email', 'password']);
  });

  test('a build without optional tools ignores every choice', () async {
    service.resetForTests(isAvailable: false, choice: _on);
    await AttributionService().captureUri(Uri.parse('https://a.test/?gclid=1'));
    expect(await service.bindTo(userWith(null)), isFalse);
    expect(service.choice, isNull);
    expect(AttributionService().syncPayload, isEmpty);
  });

  test('the choice survives a restart; a damaged one counts as no', () async {
    await service.save(_analytics, apiClient: api);
    service.resetForTests(isAvailable: true);
    await service.initialize();
    expect(service.choice, _analytics);

    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(ConsentService.storageKey, '{broken');
    await service.initialize();
    expect(service.choice, isNull);
    expect(prefs.getString('attribution_state'), isNull);
  });

  group('at a session start', () {
    test('the choice of another user is discarded', () async {
      service.resetForTests(
        isAvailable: true,
        choice: _on,
        owner: 'u2',
        isSynced: true,
      );
      expect(await service.bindTo(userWith(null)), isFalse);
      expect(service.choice, isNull);
      expect(await storedChoice(), isNull);
    });

    test('a device without a choice takes the one of the account', () async {
      expect(await service.bindTo(userWith(_analytics)), isFalse);
      expect(service.choice, _analytics);
      expect(await storedChoice(), {
        'analytics': true,
        'marketing': false,
        'owner': 'u1',
        'synced': true,
      });
    });

    test('an account without a choice gets the one of the device', () async {
      service.resetForTests(isAvailable: true, choice: _on);
      await signIn();
      expect(uploads(), [_on.toJson()]);
      expect(await storedChoice(), {
        'analytics': true,
        'marketing': true,
        'owner': 'u1',
        'synced': true,
      });
      expect((await storedSession())?.user?.consent, _on);
    });

    for (final (device, account, agreed) in [
      (_on, _off, _off),
      (_off, _on, _off),
      (_analytics, _marketing, _off),
      (_on, _analytics, _analytics),
    ]) {
      test('unsynced ${device.toJson()} meets ${account.toJson()}', () async {
        service.resetForTests(isAvailable: true, choice: device);
        users['ann'] = userWith(account).toJson();
        await signIn();
        expect(service.choice, agreed);
        expect(uploads(), [if (agreed != account) agreed.toJson()]);
        expect(await storedChoice(), containsPair('synced', true));
      });

      test('synced ${device.toJson()} meets ${account.toJson()}', () async {
        service.resetForTests(
          isAvailable: true,
          choice: device,
          owner: 'u1',
          isSynced: true,
        );
        users['ann'] = userWith(account).toJson();
        await signIn();
        expect(service.choice, agreed);
        expect(uploads(), isEmpty);
      });
    }

    test('a failed upload does not block, and is tried again', () async {
      service.resetForTests(isAvailable: true, choice: _on);
      consentStatus = 500;
      await AttributionService().captureUri(Uri.parse('https://a.test/'));
      await signIn();
      expect(to('/api/users/attribution'), hasLength(1));
      expect(await storedChoice(), containsPair('synced', false));

      consentStatus = 200;
      await signIn();
      expect(uploads(), [_on.toJson(), _on.toJson()]);
      expect(await storedChoice(), containsPair('synced', true));
    });

    test('the choice arrives before the campaign data', () async {
      service.resetForTests(isAvailable: true, choice: _on);
      await AttributionService().captureUri(
        Uri.parse('https://a.test/?utm_source=x'),
      );
      await signIn();
      expect(
        requests
            .map((request) => request.url.path)
            .where((path) => path.startsWith('/api/users')),
        ['/api/users/consent', '/api/users/attribution/'],
      );
    });
  });

  group('sign-in requests', () {
    Future<void> sendAll() async {
      await repository.register(name: 'A', email: 'ann', password: 'p');
      await repository.verifyPhoneLogin('+1', '1');
      await repository.loginWithGoogle('t');
      await repository.loginWithApple('t', nonce: 'n');
      await repository.loginWithFacebook('t');
    }

    const paths = [
      '/api/auth/register',
      '/api/auth/phone/verify',
      '/api/auth/google',
      '/api/auth/apple',
      '/api/auth/facebook',
    ];

    test('carry a choice without an owner, except the login', () async {
      service.resetForTests(isAvailable: true, choice: _analytics);
      await sendAll();
      await repository.login('ann', 'p');
      for (final path in paths) {
        expect(bodyOf(path)['consent'], _analytics.toJson(), reason: path);
      }
      expect(bodyOf('/api/auth/login'), isNot(contains('consent')));
    });

    test('carry nothing that belongs to an earlier user', () async {
      service.resetForTests(isAvailable: true, choice: _on, owner: 'u2');
      await AttributionService().captureUri(
        Uri.parse('https://a.test/?utm_source=x'),
      );
      await sendAll();
      for (final path in paths) {
        expect(
          bodyOf(path).keys,
          isNot(anyOf(contains('consent'), contains('attribution'))),
          reason: path,
        );
      }
    });
  });

  group('a choice in the settings', () {
    test('is sent as it is, also when it allows more', () async {
      await storeSession(user: userWith(_off));
      final isSaved = await service.save(
        _on,
        user: userWith(_off),
        apiClient: api,
      );
      expect(isSaved, isTrue);
      expect(uploads(), [_on.toJson()]);
    });

    test('works at once and reports a failed upload', () async {
      await storeSession(user: userWith(_on));
      service.resetForTests(isAvailable: true, choice: _on, owner: 'u1');
      await AttributionService().captureUri(Uri.parse('https://a.test/'));
      consentStatus = 500;

      final saving = service.save(_off, user: userWith(_on), apiClient: api);
      expect(service.analytics || service.marketing, isFalse);
      expect(AttributionService().syncPayload, isEmpty);
      expect(await saving, isFalse);
      final prefs = await SharedPreferences.getInstance();
      expect(prefs.getString('attribution_state'), isNull);
    });

    test('the last of two quick choices is the last to arrive', () async {
      await storeSession(user: userWith(null));
      final gate = consentGate = Completer<void>();
      final first = service.save(_on, user: userWith(null), apiClient: api);
      await settle();
      final second = service.save(_off, user: userWith(null), apiClient: api);
      await settle();
      expect(uploads(), [_on.toJson()]);
      gate.complete();
      await Future.wait([first, second]);

      expect(uploads(), [_on.toJson(), _off.toJson()]);
      expect(service.choice, _off);
      expect(await storedChoice(), containsPair('synced', true));
    });
  });

  group('account switch', () {
    test('a logout gives the next user new ids', () async {
      service.resetForTests(isAvailable: true, choice: _on);
      await signIn();
      await AttributionService().captureUri(
        Uri.parse('https://a.test/?utm_source=x&gclid=1'),
      );
      final before = AttributionService().syncPayload['anonymousId'];
      bloc.add(const LogoutEvent());
      await settle();
      final after = AttributionService().syncPayload;
      expect(after['anonymousId'], isNot(before));
      expect(after, isNot(contains('gclid')));

      users['bob'] = userWith(null, id: 'u2').toJson();
      requests.clear();
      await signIn('bob');
      expect(service.choice, isNull);
      expect(to('/api/users/'), isEmpty);
      expect(bodyOf('/api/auth/login').keys, ['email', 'password']);
    });

    test('a pending upload writes nothing to the next account', () async {
      service.resetForTests(isAvailable: true, choice: _on);
      final gate = consentGate = Completer<void>();
      await signIn();
      expect(uploads(), hasLength(1));
      bloc.add(const LogoutEvent());
      await settle();
      users['bob'] = userWith(_off, id: 'u2').toJson();
      await signIn('bob');

      // The session of the first user is over.
      consentStatus = 401;
      gate.complete();
      await settle();

      expect(uploads(), hasLength(1));
      expect(
        to('/api/users/').map((request) => request.headers['Authorization']),
        everyElement('Bearer access-ann'),
      );
      expect(service.choice, _off);
      expect((await storedSession())?.user?.consent, _off);
    });
  });
}
