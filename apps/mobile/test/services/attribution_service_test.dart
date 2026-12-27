import 'package:appsflyer_sdk/appsflyer_sdk.dart' as af;
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/services/attribution_service.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/appsflyer_bridge_io.dart' as appsflyer_io;
import 'package:shared_preferences/shared_preferences.dart';

import '../support/consent.dart';

class RecordingApiClient extends ApiClient {
  final List<Map<String, dynamic>> posts = [];
  bool shouldThrow = false;

  RecordingApiClient() : super(baseUrl: 'https://api.example.com');

  @override
  Future<dynamic> post(String endpoint, {dynamic data}) async {
    if (shouldThrow) {
      throw Exception('backend unavailable');
    }
    posts.add({'endpoint': endpoint, 'data': data});
    return {};
  }
}

class FakeAppsflyerSdk implements af.AppsflyerSdk {
  String? uid = ' appsflyer-123 ';
  final stops = <bool>[];
  int logEventCallCount = 0;
  String? lastEventName;
  Map? lastEventValues;

  @override
  Future<dynamic> initSdk({
    bool registerConversionDataCallback = false,
    bool registerOnAppOpenAttributionCallback = false,
    bool registerOnDeepLinkingCallback = false,
  }) async {
    return true;
  }

  @override
  void stop(bool isStopped) => stops.add(isStopped);

  @override
  Future<String?> getAppsFlyerUID() async => uid;

  @override
  void onInstallConversionData(Function callback) {}

  @override
  void onDeepLinking(void Function(af.DeepLinkResult result) callback) {}

  @override
  Future<bool?> logEvent(String eventName, Map? eventValues) async {
    logEventCallCount += 1;
    lastEventName = eventName;
    lastEventValues = eventValues;
    return true;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class StringBackedValue {
  @override
  String toString() => ' custom object ';
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('AttributionService', () {
    late AttributionService attributionService;

    setUp(() async {
      SharedPreferences.setMockInitialValues({});
      giveConsent();
      appsflyer_io.resetAppsflyerForTests();
      attributionService = AttributionService();
      await attributionService.resetForTesting();
    });

    tearDown(() async {
      await attributionService.resetForTesting();
      appsflyer_io.resetAppsflyerForTests();
    });

    test(
      'captures forwarded landing attribution for analytics and sync',
      () async {
        await attributionService.captureUri(
          Uri.parse(
            'https://app.example.com/signup?landing_path=%2Fpricing&latest_landing_path=%2Fpricing%3Futm_campaign%3Dlaunch&utm_source=google&utm_medium=cpc&utm_campaign=launch&utm_content=hero&utm_term=template&latest_utm_source=google&latest_utm_medium=cpc&latest_utm_campaign=launch&latest_utm_content=hero&latest_utm_term=template&gclid=gclid-initial&latest_gclid=gclid-latest&fbclid=fbclid-initial&latest_fbclid=fbclid-latest&msclkid=msclkid-initial&latest_msclkid=msclkid-latest',
          ),
        );

        expect(
          attributionService.syncPayload,
          containsPair('landingPath', '/pricing'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('latestLandingPath', '/pricing'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('utmContent', 'hero'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('latestUtmTerm', 'template'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('gclid', 'gclid-latest'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('latestGclid', 'gclid-latest'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('fbclid', 'fbclid-latest'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('latestFbclid', 'fbclid-latest'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('msclkid', 'msclkid-latest'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('latestMsclkid', 'msclkid-latest'),
        );

        expect(
          attributionService.analyticsProperties,
          containsPair('landing_path', '/pricing'),
        );
        expect(
          attributionService.analyticsProperties,
          containsPair('\$initial_landing_path', '/pricing'),
        );
        expect(
          attributionService.analyticsProperties,
          containsPair('latest_landing_path', '/pricing'),
        );
        expect(
          attributionService.analyticsProperties,
          containsPair('utm_content', 'hero'),
        );
        expect(
          attributionService.analyticsProperties,
          containsPair('utm_term', 'template'),
        );
        expect(
          attributionService.analyticsProperties,
          containsPair('fbclid', 'fbclid-latest'),
        );
        expect(
          attributionService.analyticsProperties,
          containsPair('latest_fbclid', 'fbclid-latest'),
        );
        expect(
          attributionService.analyticsProperties,
          containsPair('msclkid', 'msclkid-latest'),
        );
        expect(
          attributionService.analyticsProperties,
          containsPair('latest_msclkid', 'msclkid-latest'),
        );
        expect(
          attributionService.analyticsProperties,
          containsPair('initial_fbclid', 'fbclid-initial'),
        );
        expect(
          attributionService.analyticsProperties,
          containsPair('initial_msclkid', 'msclkid-initial'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('initialGclid', 'gclid-initial'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('initialFbclid', 'fbclid-initial'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('initialMsclkid', 'msclkid-initial'),
        );
      },
    );

    test('keeps its own ids, whatever a link says', () async {
      await attributionService.captureUri(
        Uri.parse('https://app.example.com/?utm_source=google'),
      );
      final before = attributionService.syncPayload;
      await attributionService.captureUri(
        Uri.parse(
          'https://app.example.com/signup?anonymous_id=victim&session_id=victim&utm_campaign=launch',
        ),
      );

      expect(
        attributionService.syncPayload,
        containsPair('anonymousId', before['anonymousId']),
      );
      expect(
        attributionService.syncPayload,
        containsPair('sessionId', before['sessionId']),
      );
      expect(
        attributionService.syncPayload,
        containsPair('utmSource', 'google'),
      );
      expect(
        attributionService.syncPayload,
        containsPair('latestUtmCampaign', 'launch'),
      );
    });

    test(
      'captures sanitized AppsFlyer conversion and deep link data',
      () async {
        await attributionService.captureAppsflyerConversionData({
          'payload': {
            'af_status': ' Non-organic ',
            'media_source': ' googleadwords_int ',
            'campaign': ' Launch ',
            'nested': {'google_click_id': ' conversion-gclid ', 'blank': '  '},
            'list': [
              {'clickid': 'ignored-later'},
              null,
              ' value ',
            ],
          },
        });

        expect(
          attributionService.syncPayload,
          containsPair('appsflyerStatus', 'Non-organic'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('appsflyerMediaSource', 'googleadwords_int'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('appsflyerCampaign', 'Launch'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('gclid', 'conversion-gclid'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('initialGclid', 'conversion-gclid'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('latestGclid', 'conversion-gclid'),
        );

        final conversionData =
            attributionService.syncPayload['appsflyerConversionData']
                as Map<String, dynamic>;
        expect(conversionData['nested'], isNot(contains('blank')));
        expect(conversionData['list'], [
          {'clickid': 'ignored-later'},
          'value',
        ]);

        await attributionService.captureAppsflyerDeepLinkData({
          'payload': {
            'campaign': 'deeplink',
            'items': [
              {'google_click_id': 'deep-link-gclid'},
            ],
          },
        });

        expect(
          attributionService.syncPayload,
          containsPair('gclid', 'deep-link-gclid'),
        );
        expect(
          attributionService.syncPayload,
          containsPair('latestGclid', 'deep-link-gclid'),
        );
        expect(
          attributionService.syncPayload,
          contains('appsflyerDeepLinkData'),
        );
      },
    );

    test('sanitizes non-string AppsFlyer maps and object values', () async {
      await attributionService.captureAppsflyerConversionData({
        'payload': <Object?, Object?>{
          1: <Object?, Object?>{
            'google_click_id': ' nested-gclid ',
            'blank': ' ',
          },
          'customObject': StringBackedValue(),
          'emptyMap': <Object?, Object?>{'blank': ' '},
        },
      });

      final conversionData =
          attributionService.syncPayload['appsflyerConversionData']
              as Map<String, dynamic>;

      expect(conversionData['1'], {'google_click_id': 'nested-gclid'});
      expect(conversionData, containsPair('customObject', 'custom object'));
      expect(conversionData, isNot(contains('emptyMap')));
      expect(
        attributionService.syncPayload,
        containsPair('gclid', 'nested-gclid'),
      );
    });

    test(
      'syncs attribution payload to backend and ignores backend errors',
      () async {
        final apiClient = RecordingApiClient();

        await attributionService.syncToBackend(apiClient);
        expect(apiClient.posts, isEmpty);

        await attributionService.captureUri(
          Uri.parse('https://app.example.com/?utm_source=google'),
        );
        await attributionService.syncToBackend(apiClient);

        expect(apiClient.posts, hasLength(1));
        expect(apiClient.posts.single['endpoint'], '/api/users/attribution/');
        expect(apiClient.posts.single['data'], contains('attribution'));

        apiClient.shouldThrow = true;
        await attributionService.syncToBackend(apiClient);
        expect(apiClient.posts, hasLength(1));
      },
    );

    test(
      'logAppsflyerEvent forwards sanitized event values to the SDK',
      () async {
        final fakeSdk = FakeAppsflyerSdk();
        appsflyer_io.setAppsflyerTestOverrides(
          sdkFactory: (_) => fakeSdk,
          isSupportedPlatform: () => true,
          isIOSPlatform: () => false,
          appsFlyerDevKey: () => ' dev-key ',
        );

        await attributionService.applyConsent();
        await attributionService.logAppsflyerEvent('purchase_completed', {
          'product_id': 'credits',
          'price': 9.99,
          'nullable': null,
        });

        expect(fakeSdk.logEventCallCount, 1);
        expect(fakeSdk.lastEventName, 'purchase_completed');
        expect(fakeSdk.lastEventValues, {
          'product_id': 'credits',
          'price': '9.99',
          'nullable': null,
        });
      },
    );

    test('applyConsent tolerates malformed persisted state', () async {
      SharedPreferences.setMockInitialValues({
        'attribution_state': '{bad-json',
      });
      attributionService = AttributionService();

      await attributionService.resetForTesting();
      SharedPreferences.setMockInitialValues({
        'attribution_state': '{bad-json',
      });

      await attributionService.applyConsent();

      expect(attributionService.syncPayload, contains('anonymousId'));
      expect(attributionService.syncPayload, contains('sessionId'));
    });

    test('applyConsent ignores wrong-shaped persisted state', () async {
      appsflyer_io.setAppsflyerTestOverrides(isSupportedPlatform: () => false);
      SharedPreferences.setMockInitialValues({
        'attribution_state': '["utmSource","stale-source"]',
      });
      attributionService = AttributionService();

      await attributionService.applyConsent();

      expect(attributionService.syncPayload, contains('anonymousId'));
      expect(attributionService.syncPayload, contains('sessionId'));
      expect(
        attributionService.syncPayload,
        isNot(containsPair('utmSource', 'stale-source')),
      );
      expect(
        attributionService.syncPayload,
        isNot(containsPair('latestUtmSource', 'stale-source')),
      );
    });

    test('applyConsent loads valid persisted state and AppsFlyer id', () async {
      final fakeSdk = FakeAppsflyerSdk();
      appsflyer_io.setAppsflyerTestOverrides(
        sdkFactory: (_) => fakeSdk,
        isSupportedPlatform: () => true,
        isIOSPlatform: () => false,
        appsFlyerDevKey: () => ' dev-key ',
      );
      SharedPreferences.setMockInitialValues({
        'attribution_state':
            '{"anonymousId":"stored-anon","sessionId":"stored-session","utmSource":"stored-source"}',
      });
      attributionService = AttributionService();

      await attributionService.applyConsent();

      expect(
        attributionService.syncPayload,
        containsPair('anonymousId', 'stored-anon'),
      );
      expect(
        attributionService.syncPayload,
        containsPair('sessionId', 'stored-session'),
      );
      expect(
        attributionService.syncPayload,
        containsPair('utmSource', 'stored-source'),
      );
      expect(
        attributionService.syncPayload,
        containsPair('appsflyerId', 'appsflyer-123'),
      );
      expect(
        attributionService.analyticsProperties,
        containsPair('appsflyer_id', 'appsflyer-123'),
      );
    });

    test('applyConsent treats blank persisted state as empty', () async {
      appsflyer_io.setAppsflyerTestOverrides(isSupportedPlatform: () => false);
      SharedPreferences.setMockInitialValues({'attribution_state': '   '});
      attributionService = AttributionService();

      await attributionService.applyConsent();

      expect(attributionService.syncPayload, contains('anonymousId'));
      expect(attributionService.syncPayload, contains('sessionId'));
    });

    group('consent', () {
      const link =
          'https://app.example.com/signup?utm_source=google&gclid=g-1&x=y#frag';

      Future<Set<String>> storedKeys() async =>
          (await SharedPreferences.getInstance()).getKeys();

      test('without it a link is kept in memory only', () async {
        giveConsent(analytics: false, marketing: false);
        await attributionService.captureUri(Uri.parse(link));
        await attributionService.applyConsent();

        expect(await storedKeys(), isEmpty);
        expect(attributionService.syncPayload, isEmpty);
        expect(attributionService.analyticsProperties, isEmpty);

        giveConsent();
        await attributionService.applyConsent();
        expect(
          attributionService.syncPayload,
          allOf(
            containsPair('utmSource', 'google'),
            containsPair('gclid', 'g-1'),
            containsPair('landingPath', '/signup'),
          ),
        );
      });

      test('without it the data of older versions is deleted', () async {
        SharedPreferences.setMockInitialValues({
          'attribution_state': '{"anonymousId":"old"}',
          'attribution_session_id': 'old',
        });
        giveConsent(analytics: false, marketing: false);
        await attributionService.applyConsent();
        expect(await storedKeys(), isEmpty);
      });

      test('analytics covers no click ids', () async {
        giveConsent(marketing: false);
        await attributionService.captureUri(Uri.parse(link));
        await attributionService.captureAppsflyerConversionData({
          'campaign': 'x',
          'gclid': 'g-2',
        });

        final keys = attributionService.syncPayload.keys;
        expect(keys, containsAll(['anonymousId', 'sessionId', 'utmSource']));
        expect(
          keys.where((key) => RegExp('clid|apps').hasMatch(key.toLowerCase())),
          isEmpty,
        );
        expect(
          (await SharedPreferences.getInstance()).getString(
            'attribution_state',
          ),
          isNot(contains('g-')),
        );
      });

      test('marketing covers click ids only', () async {
        giveConsent(analytics: false);
        await attributionService.captureUri(Uri.parse(link));
        expect(attributionService.syncPayload, {
          'gclid': 'g-1',
          'latestGclid': 'g-1',
          'initialGclid': 'g-1',
        });
      });

      test('withdrawal closes the gate at once, then deletes', () async {
        await attributionService.captureUri(Uri.parse(link));
        giveConsent(analytics: false, marketing: false);
        expect(attributionService.syncPayload, isEmpty);
        await attributionService.applyConsent();
        expect(await storedKeys(), isEmpty);
      });

      test('starting over gives new ids and forgets the campaign', () async {
        await attributionService.captureUri(Uri.parse(link));
        final before = attributionService.syncPayload;
        await attributionService.startOver();
        await attributionService.applyConsent();

        final after = attributionService.syncPayload;
        expect(after['anonymousId'], isNot(before['anonymousId']));
        expect(after['sessionId'], isNot(before['sessionId']));
        expect(after, isNot(contains('utmSource')));
        expect(after, isNot(contains('gclid')));
      });

      test('AppsFlyer runs only with marketing, and can come back', () async {
        final sdk = FakeAppsflyerSdk();
        appsflyer_io.setAppsflyerTestOverrides(
          sdkFactory: (_) => sdk,
          isSupportedPlatform: () => true,
          isIOSPlatform: () => false,
          appsFlyerDevKey: () => 'dev-key',
        );
        giveConsent(marketing: false);
        await attributionService.applyConsent();
        await attributionService.logAppsflyerEvent('a', {});
        expect(sdk.stops, isEmpty);

        giveConsent();
        await attributionService.applyConsent();
        giveConsent(marketing: false);
        await attributionService.applyConsent();
        await attributionService.logAppsflyerEvent('b', {});
        expect(sdk.stops, [false, true]);
        expect(sdk.logEventCallCount, 0);
        expect(attributionService.syncPayload, isNot(contains('appsflyerId')));

        giveConsent();
        await attributionService.applyConsent();
        await attributionService.logAppsflyerEvent('c', {});
        expect(sdk.stops, [false, true, false]);
        expect(sdk.logEventCallCount, 1);
        expect(
          attributionService.syncPayload,
          containsPair('appsflyerId', 'appsflyer-123'),
        );
      });
    });
  });
}
