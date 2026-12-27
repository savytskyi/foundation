import 'package:appsflyer_sdk/appsflyer_sdk.dart' as af;
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/services/appsflyer_bridge_io.dart';

class FakeAppsflyerSdk implements af.AppsflyerSdk {
  Function? conversionCallback;
  void Function(af.DeepLinkResult result)? deepLinkCallback;
  String? uid = ' appsflyer-123 ';
  bool throwOnInit = false;
  Object? logEventError;
  int initCallCount = 0;
  int logEventCallCount = 0;
  bool? registeredConversionCallback;
  bool? registeredDeepLinkingCallback;
  String? lastEventName;
  Map? lastEventValues;

  @override
  Future<dynamic> initSdk({
    bool registerConversionDataCallback = false,
    bool registerOnAppOpenAttributionCallback = false,
    bool registerOnDeepLinkingCallback = false,
  }) async {
    initCallCount += 1;
    registeredConversionCallback = registerConversionDataCallback;
    registeredDeepLinkingCallback = registerOnDeepLinkingCallback;
    if (throwOnInit) {
      throw StateError('init failed');
    }
    return true;
  }

  @override
  void stop(bool isStopped) {}

  @override
  Future<String?> getAppsFlyerUID() async => uid;

  @override
  void onInstallConversionData(Function callback) {
    conversionCallback = callback;
  }

  @override
  void onDeepLinking(void Function(af.DeepLinkResult result) callback) {
    deepLinkCallback = callback;
  }

  @override
  Future<bool?> logEvent(String eventName, Map? eventValues) async {
    logEventCallCount += 1;
    lastEventName = eventName;
    lastEventValues = eventValues;
    final error = logEventError;
    if (error != null) {
      throw error;
    }
    return true;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  tearDown(resetAppsflyerForTests);

  test(
    'initializeAppsflyer returns on unsupported desktop platforms',
    () async {
      var conversionCalled = false;
      var deepLinkCalled = false;
      var idCalled = false;

      await initializeAppsflyer(
        onConversionData: (payload) async {
          conversionCalled = true;
        },
        onDeepLinkData: (payload) async {
          deepLinkCalled = true;
        },
        onAppsflyerId: (id) async {
          idCalled = true;
        },
      );

      expect(conversionCalled, isFalse);
      expect(deepLinkCalled, isFalse);
      expect(idCalled, isFalse);
    },
  );

  test('logAppsflyerEvent is a no-op before sdk initialization', () async {
    await logAppsflyerEvent('purchase_completed', {
      'product_id': 'credits',
      'price': 9.99,
      'nullable': null,
    });
  });

  test('initializeAppsflyer wires callbacks and trims AppsFlyer id', () async {
    final fakeSdk = FakeAppsflyerSdk();
    late af.AppsFlyerOptions capturedOptions;
    var sdkFactoryCalls = 0;
    final conversionPayloads = <Map<String, dynamic>>[];
    final deepLinkPayloads = <Map<String, dynamic>>[];
    final appsflyerIds = <String>[];

    setAppsflyerTestOverrides(
      sdkFactory: (options) {
        sdkFactoryCalls += 1;
        capturedOptions = options;
        return fakeSdk;
      },
      isSupportedPlatform: () => true,
      isIOSPlatform: () => true,
      appsFlyerDevKey: () => ' dev-key ',
      appsFlyerAppleAppId: () => ' apple-app-id ',
    );

    await initializeAppsflyer(
      onConversionData: (payload) async {
        conversionPayloads.add(payload);
      },
      onDeepLinkData: (payload) async {
        deepLinkPayloads.add(payload);
      },
      onAppsflyerId: (id) async {
        appsflyerIds.add(id);
      },
    );

    expect(sdkFactoryCalls, 1);
    expect(capturedOptions.afDevKey, 'dev-key');
    expect(capturedOptions.appId, 'apple-app-id');
    expect(fakeSdk.initCallCount, 1);
    expect(fakeSdk.registeredConversionCallback, isTrue);
    expect(fakeSdk.registeredDeepLinkingCallback, isTrue);
    expect(appsflyerIds, ['appsflyer-123']);

    fakeSdk.conversionCallback!({1: 'one', 'campaign': 'spring'});
    fakeSdk.deepLinkCallback!(
      af.DeepLinkResult(
        null,
        af.DeepLink({'deep_link_value': 'profile', 'campaign': 'spring'}),
        af.Status.FOUND,
      ),
    );
    await Future<void>.delayed(Duration.zero);

    expect(conversionPayloads, [
      {'1': 'one', 'campaign': 'spring'},
    ]);
    expect(deepLinkPayloads, [
      {
        'status': 'FOUND',
        'payload': {'deep_link_value': 'profile', 'campaign': 'spring'},
      },
    ]);

    await initializeAppsflyer(
      onConversionData: (_) async {},
      onDeepLinkData: (_) async {},
      onAppsflyerId: (_) async {},
    );

    expect(sdkFactoryCalls, 1);
    expect(fakeSdk.initCallCount, 1);
  });

  test('initializeAppsflyer skips iOS setup when app id is empty', () async {
    var sdkFactoryCalls = 0;

    setAppsflyerTestOverrides(
      sdkFactory: (options) {
        sdkFactoryCalls += 1;
        return FakeAppsflyerSdk();
      },
      isSupportedPlatform: () => true,
      isIOSPlatform: () => true,
      appsFlyerDevKey: () => 'dev-key',
      appsFlyerAppleAppId: () => ' ',
    );

    await initializeAppsflyer(
      onConversionData: (_) async {},
      onDeepLinkData: (_) async {},
      onAppsflyerId: (_) async {},
    );

    expect(sdkFactoryCalls, 0);
  });

  test('initializeAppsflyer skips sdk setup when dev key is empty', () async {
    var sdkFactoryCalls = 0;

    setAppsflyerTestOverrides(
      sdkFactory: (options) {
        sdkFactoryCalls += 1;
        return FakeAppsflyerSdk();
      },
      isSupportedPlatform: () => true,
      isIOSPlatform: () => false,
      appsFlyerDevKey: () => ' ',
    );

    await initializeAppsflyer(
      onConversionData: (_) async {},
      onDeepLinkData: (_) async {},
      onAppsflyerId: (_) async {},
    );

    expect(sdkFactoryCalls, 0);
  });

  test('reset restores default key providers used by skip paths', () async {
    var sdkFactoryCalls = 0;

    setAppsflyerTestOverrides(
      sdkFactory: (options) {
        sdkFactoryCalls += 1;
        return FakeAppsflyerSdk();
      },
      isSupportedPlatform: () => true,
    );

    await initializeAppsflyer(
      onConversionData: (_) async {},
      onDeepLinkData: (_) async {},
      onAppsflyerId: (_) async {},
    );

    resetAppsflyerForTests();
    setAppsflyerTestOverrides(
      sdkFactory: (options) {
        sdkFactoryCalls += 1;
        return FakeAppsflyerSdk();
      },
      isSupportedPlatform: () => true,
      isIOSPlatform: () => true,
      appsFlyerDevKey: () => 'dev-key',
    );

    await initializeAppsflyer(
      onConversionData: (_) async {},
      onDeepLinkData: (_) async {},
      onAppsflyerId: (_) async {},
    );

    expect(sdkFactoryCalls, 0);
  });

  test('initializeAppsflyer catches init failures and can retry', () async {
    final failingSdk = FakeAppsflyerSdk()..throwOnInit = true;
    final succeedingSdk = FakeAppsflyerSdk();
    final createdSdks = <FakeAppsflyerSdk>[failingSdk, succeedingSdk];
    var sdkFactoryCalls = 0;
    final appsflyerIds = <String>[];

    setAppsflyerTestOverrides(
      sdkFactory: (_) => createdSdks[sdkFactoryCalls++],
      isSupportedPlatform: () => true,
      isIOSPlatform: () => false,
      appsFlyerDevKey: () => 'dev-key',
    );
    Future<void> captureAppsflyerId(String id) async {
      appsflyerIds.add(id);
    }

    await initializeAppsflyer(
      onConversionData: (_) async {},
      onDeepLinkData: (_) async {},
      onAppsflyerId: captureAppsflyerId,
    );

    expect(sdkFactoryCalls, 1);
    expect(failingSdk.initCallCount, 1);
    expect(appsflyerIds, isEmpty);

    await initializeAppsflyer(
      onConversionData: (_) async {},
      onDeepLinkData: (_) async {},
      onAppsflyerId: captureAppsflyerId,
    );

    expect(sdkFactoryCalls, 2);
    expect(succeedingSdk.initCallCount, 1);
    expect(appsflyerIds, ['appsflyer-123']);
  });

  test(
    'logAppsflyerEvent stringifies event properties for SDK payload',
    () async {
      final fakeSdk = FakeAppsflyerSdk();

      setAppsflyerTestOverrides(
        sdkFactory: (_) => fakeSdk,
        isSupportedPlatform: () => true,
        isIOSPlatform: () => false,
        appsFlyerDevKey: () => 'dev-key',
      );
      await initializeAppsflyer(
        onConversionData: (_) async {},
        onDeepLinkData: (_) async {},
        onAppsflyerId: (_) async {},
      );

      await logAppsflyerEvent('purchase_completed', {
        'product_id': 'credits',
        'price': 9.99,
        'consumable': true,
        'nullable': null,
      });

      expect(fakeSdk.logEventCallCount, 1);
      expect(fakeSdk.lastEventName, 'purchase_completed');
      expect(fakeSdk.lastEventValues, {
        'product_id': 'credits',
        'price': '9.99',
        'consumable': 'true',
        'nullable': null,
      });
    },
  );

  test('logAppsflyerEvent swallows SDK logging failures', () async {
    final fakeSdk = FakeAppsflyerSdk()..logEventError = StateError('boom');

    setAppsflyerTestOverrides(
      sdkFactory: (_) => fakeSdk,
      isSupportedPlatform: () => true,
      isIOSPlatform: () => false,
      appsFlyerDevKey: () => 'dev-key',
    );
    await initializeAppsflyer(
      onConversionData: (_) async {},
      onDeepLinkData: (_) async {},
      onAppsflyerId: (_) async {},
    );

    await logAppsflyerEvent('purchase_completed', {'product_id': 'credits'});

    expect(fakeSdk.logEventCallCount, 1);
  });

  test(
    'initializeAppsflyer can use the restored default SDK factory',
    () async {
      const apiChannel = MethodChannel('af-api');
      const callbacksChannel = MethodChannel('callbacks');
      final apiCalls = <MethodCall>[];
      final callbackCalls = <MethodCall>[];
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(apiChannel, (call) async {
            apiCalls.add(call);
            if (call.method == 'getAppsFlyerUID') {
              return ' default-appsflyer-id ';
            }
            return true;
          });
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(callbacksChannel, (call) async {
            callbackCalls.add(call);
            return true;
          });
      addTearDown(() {
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(apiChannel, null);
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(callbacksChannel, null);
      });

      setAppsflyerTestOverrides(
        isSupportedPlatform: () => true,
        appsFlyerDevKey: () => 'dev-key',
      );
      final appsflyerIds = <String>[];

      await initializeAppsflyer(
        onConversionData: (_) async {},
        onDeepLinkData: (_) async {},
        onAppsflyerId: (id) async {
          appsflyerIds.add(id);
        },
      );

      expect(appsflyerIds, ['default-appsflyer-id']);
      expect(
        callbackCalls.map((call) => call.arguments),
        containsAll(['onInstallConversionData', 'onDeepLinking']),
      );
      final initCall = apiCalls.singleWhere((call) => call.method == 'initSdk');
      expect(initCall.arguments, containsPair('afDevKey', 'dev-key'));
      expect(apiCalls.map((call) => call.method), contains('getAppsFlyerUID'));
    },
  );
}
