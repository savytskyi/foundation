import 'package:flutter/foundation.dart'
    show TargetPlatform, debugDefaultTargetPlatformOverride;
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_core_platform_interface/test.dart';
import 'package:flutter_app/services/attribution_service.dart';
import 'package:flutter_app/utils/app_analytics.dart';
import 'package:mixpanel_flutter/codec/mixpanel_message_codec.dart';
import 'package:sentry_flutter/sentry_flutter.dart' show Sentry;
import 'package:shared_preferences/shared_preferences.dart';

import '../support/consent.dart';

const _posthogChannel = MethodChannel('posthog_flutter');
const _facebookChannel = MethodChannel('flutter.oddbit.id/facebook_app_events');
const _firebaseAnalyticsChannel = MethodChannel(
  'plugins.flutter.io/firebase_analytics',
);
const _mixpanelChannel = MethodChannel(
  'mixpanel_flutter',
  StandardMethodCodec(MixpanelMessageCodec()),
);

class _MethodCallRecorder {
  final List<MethodCall> calls = [];

  Future<dynamic> handle(MethodCall call) async {
    calls.add(call);
    return null;
  }

  List<MethodCall> named(String method) {
    return calls.where((call) => call.method == method).toList();
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setupFirebaseCoreMocks();

  setUpAll(() async {
    await Firebase.initializeApp();
  });

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    giveConsent();
    await AttributionService().resetForTesting();
    AppAnalytics().resetForTests();
  });

  tearDown(() async {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_posthogChannel, null);
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_facebookChannel, null);
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_firebaseAnalyticsChannel, null);
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_mixpanelChannel, null);
    debugDefaultTargetPlatformOverride = null;
    AppAnalytics().resetForTests();
    await AttributionService().resetForTesting();
  });

  test('debug builds disable tracking and tolerate no-op track calls', () {
    final analytics = AppAnalytics();

    analytics.setAdminUserIds(['admin-1', '']);

    expect(analytics.disableTracking(), isTrue);
    analytics.track('Screen Open', properties: {'screen': 'Home'});
    analytics.trackLogin('email');
    analytics.trackAddCard();
  });

  test('captureException accepts arbitrary errors', () {
    final analytics = AppAnalytics();
    final stackTrace = StackTrace.current;

    analytics.captureException(Exception('boom'), stackTrace);
  });

  test('applyConsent is idempotent without a configured PostHog key', () async {
    final posthogCalls = _MethodCallRecorder();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_posthogChannel, posthogCalls.handle);
    debugDefaultTargetPlatformOverride = TargetPlatform.macOS;

    final analytics = AppAnalytics()..setDebugModeOverrideForTests(false);

    await analytics.applyConsent();
    await analytics.applyConsent();

    expect(posthogCalls.calls, isEmpty);
  });

  test('applyConsent configures PostHog when a key is provided', () async {
    final posthogCalls = _MethodCallRecorder();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_posthogChannel, posthogCalls.handle);
    debugDefaultTargetPlatformOverride = TargetPlatform.macOS;

    final analytics = AppAnalytics()
      ..setDebugModeOverrideForTests(false)
      ..setPostHogConfigOverrideForTests(
        apiKey: 'posthog-test-key',
        host: 'https://posthog.example.test',
      );

    await analytics.applyConsent();
    await analytics.applyConsent();

    final setupCall = posthogCalls.named('setup').single;
    final setupArguments = setupCall.arguments as Map;
    expect(setupArguments, containsPair('apiKey', 'posthog-test-key'));
    expect(
      setupArguments,
      containsPair('host', 'https://posthog.example.test'),
    );
    expect(setupArguments, containsPair('personProfiles', 'always'));
    expect(
      setupArguments,
      containsPair('captureApplicationLifecycleEvents', true),
    );
    expect(setupArguments, containsPair('debug', false));
  });

  test('uses no analytics service that is not configured', () async {
    final calls = _MethodCallRecorder();
    for (final channel in [
      _posthogChannel,
      _facebookChannel,
      _mixpanelChannel,
    ]) {
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(channel, calls.handle);
    }
    debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
    final analytics = AppAnalytics()..setDebugModeOverrideForTests(false);

    await analytics.applyConsent();
    analytics.setUser(id: 'user-1');
    analytics.track('Purchase Started');
    await analytics.logout();
    await pumpEventQueue();

    expect(analytics.mixpanel, isNull);
    expect(calls.calls, isEmpty);
  });

  test('setUser applies debug tracking guard and logout clears it', () async {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_posthogChannel, (call) async {
          return null;
        });
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_facebookChannel, (call) async {
          return null;
        });

    final analytics = AppAnalytics();

    analytics.setAdminUserIds(['admin-1']);
    analytics.setUser(id: 'admin-1', isPremium: true);

    expect(analytics.disableTracking(), isTrue);

    await analytics.logout();
    await Future<void>.delayed(Duration.zero);

    expect(analytics.disableTracking(), isTrue);
  });

  test('setUser does not tell Sentry who the user is', () async {
    await Sentry.init((options) {
      options.dsn = 'https://public@example.com/1';
    });

    try {
      final analytics = AppAnalytics();

      analytics.setUser(id: 'user-1', isPremium: true);
      await pumpEventQueue();

      // ignore: invalid_use_of_internal_member
      expect(Sentry.currentHub.scope.user, isNull);
    } finally {
      await Sentry.close();
    }
  });

  test(
    'trackPurchaseCompleted builds purchase payload in debug mode',
    () async {
      final analytics = AppAnalytics();

      await analytics.trackPurchaseCompleted(
        productId: 'credits_50',
        productName: '50 Credits',
        purchaseKind: 'one_time',
        provider: 'stripe',
        priceCents: 499,
        duration: 'monthly',
        isConsumable: true,
        value: 50,
        planId: 'plan-monthly',
        subscriptionId: 'sub-1',
        providerProductId: 'stripe_credits',
      );
    },
  );

  test(
    'trackPurchaseCompleted sends Firebase ads conversion and purchase events',
    () async {
      final firebaseCalls = _MethodCallRecorder();
      final posthogCalls = _MethodCallRecorder();
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(
            _firebaseAnalyticsChannel,
            firebaseCalls.handle,
          );
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(_posthogChannel, posthogCalls.handle);
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(
            _facebookChannel,
            _MethodCallRecorder().handle,
          );

      final analytics = AppAnalytics()..setDebugModeOverrideForTests(false);

      await analytics.trackPurchaseCompleted(
        productId: 'credits_100',
        productName: '100 Credits',
        purchaseKind: 'one_time',
        provider: 'stripe',
        priceCents: 1234,
        currency: 'EUR',
      );
      await pumpEventQueue();

      final firebaseEvents = firebaseCalls.named('Analytics#logEvent');
      expect(
        firebaseEvents.map((call) => (call.arguments as Map)['eventName']),
        containsAll([
          'purchase_completed',
          'ads_conversion_Purchase_1',
          'purchase',
        ]),
      );

      final adsConversion = firebaseEvents.singleWhere(
        (call) =>
            (call.arguments as Map)['eventName'] == 'ads_conversion_Purchase_1',
      );
      expect(
        (adsConversion.arguments as Map)['parameters'],
        containsPair('product_id', 'credits_100'),
      );
      expect(
        (adsConversion.arguments as Map)['parameters'],
        containsPair('provider', 'stripe'),
      );

      final purchase = firebaseEvents.singleWhere(
        (call) => (call.arguments as Map)['eventName'] == 'purchase',
      );
      expect(
        (purchase.arguments as Map)['parameters'],
        containsPair('currency', 'EUR'),
      );
      expect(
        (purchase.arguments as Map)['parameters'],
        containsPair('value', 12.34),
      );
    },
  );

  test('track sends screen views with attribution and mobile events', () async {
    final posthogCalls = _MethodCallRecorder();
    final facebookCalls = _MethodCallRecorder();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_posthogChannel, posthogCalls.handle);
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_facebookChannel, facebookCalls.handle);
    debugDefaultTargetPlatformOverride = TargetPlatform.android;

    await AttributionService().captureUri(
      Uri.parse('https://example.test/welcome?utm_source=google&gclid=gclid-1'),
    );
    final analytics = AppAnalytics()
      ..setDebugModeOverrideForTests(false)
      ..setPostHogConfigOverrideForTests(apiKey: 'posthog-test-key')
      ..setFacebookOverrideForTests(true);

    analytics.track('Screen Open', properties: {'screen': 'Home'});
    await pumpEventQueue();

    final screenCall = posthogCalls.named('screen').single;
    final screenArguments = screenCall.arguments as Map;
    expect(screenArguments['screenName'], 'Home');
    expect(screenArguments['properties'], containsPair('screen', 'Home'));
    expect(screenArguments['properties'], containsPair('platform', 'android'));
    expect(screenArguments['properties'], containsPair('gclid', 'gclid-1'));

    final facebookEvent = facebookCalls.named('logEvent').single;
    final facebookArguments = facebookEvent.arguments as Map;
    expect(facebookArguments['name'], 'screen_open');
    expect(
      facebookArguments['parameters'],
      containsPair('utm_source', 'google'),
    );
  });

  test('track sends non-screen events through PostHog capture', () async {
    final posthogCalls = _MethodCallRecorder();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_posthogChannel, posthogCalls.handle);
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
          _facebookChannel,
          _MethodCallRecorder().handle,
        );
    debugDefaultTargetPlatformOverride = TargetPlatform.android;

    final analytics = AppAnalytics()
      ..setDebugModeOverrideForTests(false)
      ..setPostHogConfigOverrideForTests(apiKey: 'posthog-test-key')
      ..setFacebookOverrideForTests(true);

    analytics.track('Purchase Started', properties: {'sku': 'credits_50'});
    await pumpEventQueue();

    final captureCall = posthogCalls.named('capture').single;
    final arguments = captureCall.arguments as Map;
    expect(arguments['eventName'], 'purchase_started');
    expect(arguments['properties'], containsPair('sku', 'credits_50'));
    expect(arguments['properties'], containsPair('platform', 'android'));
  });

  test('setUser identifies paid users and respects admin exclusions', () async {
    final posthogCalls = _MethodCallRecorder();
    final facebookCalls = _MethodCallRecorder();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_posthogChannel, posthogCalls.handle);
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(_facebookChannel, facebookCalls.handle);

    await AttributionService().captureUri(
      Uri.parse(
        'https://example.test/?utm_source=google&utm_medium=cpc'
        '&utm_campaign=spring&gclid=gclid-1',
      ),
    );
    final analytics = AppAnalytics()
      ..setDebugModeOverrideForTests(false)
      ..setPostHogConfigOverrideForTests(apiKey: 'posthog-test-key')
      ..setFacebookOverrideForTests(true);

    analytics.setUser(id: 'user-1', isPremium: true);
    await pumpEventQueue();

    expect(analytics.disableTracking(), isFalse);

    final identifyCall = posthogCalls.named('identify').single;
    final identifyArguments = identifyCall.arguments as Map;
    expect(identifyArguments['userId'], 'user-1');
    expect(
      identifyArguments['userProperties'],
      containsPair('is_premium', true),
    );
    expect(
      identifyArguments['userProperties'],
      containsPair('gclid', 'gclid-1'),
    );
    expect(
      identifyArguments['userPropertiesSetOnce'],
      containsPair('initial_gclid', 'gclid-1'),
    );

    expect(facebookCalls.named('setUserID').single.arguments, 'user-1');
    expect(facebookCalls.named('setUserData'), isEmpty);

    analytics.setAdminUserIds(['user-1']);

    expect(analytics.disableTracking(), isTrue);
  });

  group('consent', () {
    late _MethodCallRecorder posthog;
    late _MethodCallRecorder facebook;
    late _MethodCallRecorder firebase;
    late AppAnalytics analytics;

    void clear() {
      for (final recorder in [posthog, facebook, firebase]) {
        recorder.calls.clear();
      }
    }

    Iterable<String> events() =>
        firebase.named('Analytics#logEvent').map((call) => call.method);

    List<Object?> collection() => [
      for (final call in firebase.named(
        'Analytics#setAnalyticsCollectionEnabled',
      ))
        (call.arguments as Map)['enabled'],
    ];

    setUp(() {
      posthog = _MethodCallRecorder();
      facebook = _MethodCallRecorder();
      firebase = _MethodCallRecorder();
      for (final (channel, recorder) in [
        (_posthogChannel, posthog),
        (_facebookChannel, facebook),
        (_firebaseAnalyticsChannel, firebase),
      ]) {
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(channel, recorder.handle);
      }
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      analytics = AppAnalytics()
        ..setDebugModeOverrideForTests(false)
        ..setPostHogConfigOverrideForTests(apiKey: 'key')
        ..setFacebookOverrideForTests(true);
    });

    Future<void> useEverything() async {
      analytics.setUser(id: 'u1');
      analytics.track('Something');
      analytics.trackLogin('email');
      analytics.trackAddCard();
      await analytics.trackPurchaseCompleted(
        productId: 'p',
        productName: 'P',
        purchaseKind: 'one_time',
        provider: 'stripe',
        priceCents: 1,
      );
      await pumpEventQueue();
    }

    test('without it no tool starts and nothing is sent', () async {
      giveConsent(analytics: false, marketing: false);
      await analytics.applyConsent();
      expect(collection(), [false]);
      expect(firebase.named('Analytics#resetAnalyticsData'), hasLength(1));
      expect(facebook.calls.map((call) => call.method), [
        'clearUserData',
        'clearUserID',
      ]);
      clear();

      await useEverything();
      expect(posthog.calls, isEmpty);
      expect(facebook.calls, isEmpty);
      expect(firebase.calls, isEmpty);
    });

    test('analytics does not start marketing tools', () async {
      giveConsent(marketing: false);
      await analytics.applyConsent();
      final consent = firebase.named('Analytics#setConsent').single;
      expect(consent.arguments, containsPair('adStorageConsentGranted', false));
      expect(
        consent.arguments,
        containsPair('analyticsStorageConsentGranted', true),
      );
      clear();

      await useEverything();
      expect(facebook.calls, isEmpty);
      expect(posthog.named('capture'), isNotEmpty);
      expect(events(), isNotEmpty);
    });

    test('marketing does not start analytics tools', () async {
      giveConsent(analytics: false);
      await analytics.applyConsent();
      expect(collection(), [false]);
      clear();

      await useEverything();
      expect(facebook.named('logEvent'), isNotEmpty);
      expect(facebook.named('setUserData'), isEmpty);
      expect(posthog.calls, isEmpty);
      expect(firebase.calls, isEmpty);
    });

    test('withdrawal stops the tools, a new consent starts them', () async {
      await analytics.applyConsent();
      analytics.setUser(id: 'u1');
      await pumpEventQueue();
      clear();

      giveConsent(analytics: false, marketing: false);
      await analytics.applyConsent();
      expect(posthog.calls.map((call) => call.method), ['disable', 'reset']);
      expect(collection(), [false]);
      expect(facebook.named('clearUserID'), hasLength(1));
      clear();

      giveConsent();
      await analytics.applyConsent();
      await pumpEventQueue();
      expect(posthog.calls.map((call) => call.method), [
        'enable',
        'reset',
        'identify',
      ]);
      expect(collection(), [true]);
      expect(facebook.named('setUserID').single.arguments, 'u1');
    });

    test('a logout resets every identity', () async {
      await analytics.applyConsent();
      analytics.setUser(id: 'u1');
      await pumpEventQueue();
      clear();

      await analytics.logout();
      expect(posthog.named('reset'), hasLength(1));
      expect(firebase.named('Analytics#resetAnalyticsData'), hasLength(1));
      expect(facebook.named('clearUserID'), hasLength(1));
    });
  });
}
