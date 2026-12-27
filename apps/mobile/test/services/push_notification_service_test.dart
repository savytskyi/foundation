import 'dart:async';
import 'dart:typed_data';

import 'package:device_info_plus/device_info_plus.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_core_platform_interface/test.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:firebase_messaging_platform_interface/firebase_messaging_platform_interface.dart'
    as messaging_platform;
import 'package:flutter/foundation.dart'
    show TargetPlatform, debugDefaultTargetPlatformOverride;
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/call_service.dart';
import 'package:flutter_app/services/push_notification_service.dart';
import 'package:flutter_callkit_incoming/entities/entities.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:plugin_platform_interface/plugin_platform_interface.dart';

class FakeMessagingClient implements FirebaseMessagingClient {
  FakeMessagingClient({this.token, this.initialMessage});

  final StreamController<RemoteMessage> _onMessageController =
      StreamController.broadcast();
  final StreamController<RemoteMessage> _onMessageOpenedController =
      StreamController.broadcast();
  final StreamController<String> _onTokenRefreshController =
      StreamController.broadcast();

  String? token;
  RemoteMessage? initialMessage;
  int permissionRequests = 0;
  Object? getTokenError;

  @override
  Stream<RemoteMessage> get onMessage => _onMessageController.stream;

  @override
  Stream<RemoteMessage> get onMessageOpenedApp =>
      _onMessageOpenedController.stream;

  @override
  Stream<String> get onTokenRefresh => _onTokenRefreshController.stream;

  @override
  Future<RemoteMessage?> getInitialMessage() async => initialMessage;

  @override
  Future<String?> getToken() async {
    final error = getTokenError;
    if (error != null) {
      throw error;
    }
    return token;
  }

  @override
  Future<void> requestPermission({
    bool alert = true,
    bool badge = true,
    bool sound = true,
    bool provisional = false,
  }) async {
    permissionRequests += 1;
  }

  void addForegroundMessage(RemoteMessage message) {
    _onMessageController.add(message);
  }

  void addOpenedMessage(RemoteMessage message) {
    _onMessageOpenedController.add(message);
  }

  Future<void> addTokenRefresh(String refreshedToken) async {
    token = refreshedToken;
    _onTokenRefreshController.add(refreshedToken);
    await Future<void>.delayed(Duration.zero);
    await Future<void>.delayed(Duration.zero);
  }

  Future<void> close() async {
    await _onMessageController.close();
    await _onMessageOpenedController.close();
    await _onTokenRefreshController.close();
  }
}

class RecordingFirebaseMessagingPlatform
    extends messaging_platform.FirebaseMessagingPlatform
    with MockPlatformInterfaceMixin {
  final StreamController<String> tokenRefreshController =
      StreamController.broadcast();

  RemoteMessage? initialMessage = const RemoteMessage(messageId: 'initial');
  String? token = 'fcm-token';
  int permissionRequests = 0;
  Map<String, bool> lastPermissionRequest = {};

  @override
  messaging_platform.FirebaseMessagingPlatform delegateFor({
    required FirebaseApp app,
  }) {
    return this;
  }

  @override
  messaging_platform.FirebaseMessagingPlatform setInitialValues({
    bool? isAutoInitEnabled,
  }) {
    return this;
  }

  @override
  Future<RemoteMessage?> getInitialMessage() async => initialMessage;

  @override
  Future<String?> getToken({String? vapidKey}) async => token;

  @override
  Stream<String> get onTokenRefresh => tokenRefreshController.stream;

  @override
  Future<messaging_platform.NotificationSettings> requestPermission({
    bool alert = true,
    bool announcement = false,
    bool badge = true,
    bool carPlay = false,
    bool criticalAlert = false,
    bool provisional = false,
    bool sound = true,
    bool providesAppNotificationSettings = false,
  }) async {
    permissionRequests += 1;
    lastPermissionRequest = {
      'alert': alert,
      'badge': badge,
      'sound': sound,
      'provisional': provisional,
    };
    return const messaging_platform.NotificationSettings(
      alert: messaging_platform.AppleNotificationSetting.enabled,
      announcement: messaging_platform.AppleNotificationSetting.disabled,
      authorizationStatus: messaging_platform.AuthorizationStatus.authorized,
      badge: messaging_platform.AppleNotificationSetting.enabled,
      carPlay: messaging_platform.AppleNotificationSetting.disabled,
      criticalAlert: messaging_platform.AppleNotificationSetting.disabled,
      lockScreen: messaging_platform.AppleNotificationSetting.enabled,
      notificationCenter: messaging_platform.AppleNotificationSetting.enabled,
      providesAppNotificationSettings:
          messaging_platform.AppleNotificationSetting.disabled,
      showPreviews: messaging_platform.AppleShowPreviewSetting.always,
      sound: messaging_platform.AppleNotificationSetting.enabled,
      timeSensitive: messaging_platform.AppleNotificationSetting.disabled,
    );
  }

  Future<void> close() async {
    await tokenRefreshController.close();
  }
}

class FakeLocalNotificationsClient implements LocalNotificationsClient {
  int initializeCalls = 0;
  int showCalls = 0;
  int androidPermissionCalls = 0;
  Object? initializeError;
  String? lastTitle;
  String? lastBody;
  String? lastPayload;
  void Function(NotificationResponse response)? lastResponseHandler;

  @override
  Future<void> initialize(
    InitializationSettings settings, {
    void Function(NotificationResponse response)?
    onDidReceiveNotificationResponse,
  }) async {
    initializeCalls += 1;
    final error = initializeError;
    if (error != null) {
      throw error;
    }
    lastResponseHandler = onDidReceiveNotificationResponse;
  }

  @override
  Future<void> show(
    int id,
    String? title,
    String? body,
    NotificationDetails notificationDetails, {
    String? payload,
  }) async {
    showCalls += 1;
    lastTitle = title;
    lastBody = body;
    lastPayload = payload;
  }

  @override
  Future<void> requestAndroidPermissions() async {
    androidPermissionCalls += 1;
  }
}

class RecordingAndroidLocalNotificationsPlugin
    extends AndroidFlutterLocalNotificationsPlugin {
  int initializeCalls = 0;
  int showCalls = 0;
  int permissionCalls = 0;
  AndroidInitializationSettings? lastInitializationSettings;
  AndroidNotificationDetails? lastNotificationDetails;
  DidReceiveNotificationResponseCallback? lastResponseHandler;
  int? lastId;
  String? lastTitle;
  String? lastBody;
  String? lastPayload;

  @override
  Future<bool> initialize(
    AndroidInitializationSettings initializationSettings, {
    DidReceiveNotificationResponseCallback? onDidReceiveNotificationResponse,
    DidReceiveBackgroundNotificationResponseCallback?
    onDidReceiveBackgroundNotificationResponse,
  }) async {
    initializeCalls += 1;
    lastInitializationSettings = initializationSettings;
    lastResponseHandler = onDidReceiveNotificationResponse;
    return true;
  }

  @override
  Future<void> show(
    int id,
    String? title,
    String? body, {
    AndroidNotificationDetails? notificationDetails,
    String? payload,
  }) async {
    showCalls += 1;
    lastId = id;
    lastTitle = title;
    lastBody = body;
    lastNotificationDetails = notificationDetails;
    lastPayload = payload;
  }

  @override
  Future<bool?> requestNotificationsPermission() async {
    permissionCalls += 1;
    return true;
  }
}

class FakeCallKitClient implements CallKitClient {
  final List<CallKitParams> shownCalls = [];
  final List<String> endedCalls = [];

  @override
  Stream<CallEvent?> get onEvent => const Stream.empty();

  @override
  Future<dynamic> getDevicePushTokenVoIP() async => null;

  @override
  Future<void> endCall(String callId) async {
    endedCalls.add(callId);
  }

  @override
  Future<void> showCallkitIncoming(CallKitParams params) async {
    shownCalls.add(params);
  }
}

class FakeDeviceInfoProvider implements DeviceInfoProvider {
  FakeDeviceInfoProvider(this.info);

  final Map<String, String> info;

  @override
  Future<Map<String, String>> getDeviceInfo(PushPlatformInfo platform) async {
    return info;
  }
}

class FakeApiClient extends ApiClient {
  FakeApiClient() : super(baseUrl: 'http://test');

  String? lastEndpoint;
  String? lastGetEndpoint;
  String? lastDeleteEndpoint;
  Map<String, dynamic>? lastData;
  dynamic postResponse = {'id': 'push-token-1'};
  dynamic getResponse = <dynamic>[];
  Object? postError;
  Object? getError;
  Object? deleteError;

  @override
  Future<dynamic> post(String endpoint, {Map<String, dynamic>? data}) async {
    final error = postError;
    if (error != null) {
      throw error;
    }
    lastEndpoint = endpoint;
    lastData = data;
    return postResponse;
  }

  @override
  Future<dynamic> get(String endpoint) async {
    final error = getError;
    if (error != null) {
      throw error;
    }
    lastGetEndpoint = endpoint;
    return getResponse;
  }

  @override
  Future<dynamic> delete(String endpoint, {Map<String, dynamic>? data}) async {
    final error = deleteError;
    if (error != null) {
      throw error;
    }
    lastDeleteEndpoint = endpoint;
    return null;
  }
}

FlutterLocalNotificationsPlatform? _readLocalNotificationsPlatformOrNull() {
  try {
    return FlutterLocalNotificationsPlatform.instance;
  } catch (_) {
    return null;
  }
}

PushNotificationDependencies _dependencies({
  required FakeMessagingClient messaging,
  required FakeLocalNotificationsClient localNotifications,
  FakeDeviceInfoProvider? deviceInfoProvider,
  PushPlatformInfo platform = const PushPlatformInfo(
    isIOS: false,
    isAndroid: true,
    isMacOS: false,
    isWindows: false,
    isLinux: false,
    isWeb: false,
  ),
}) {
  return PushNotificationDependencies(
    messaging: messaging,
    localNotifications: localNotifications,
    deviceInfoProvider:
        deviceInfoProvider ??
        FakeDeviceInfoProvider({
          'deviceId': 'device-1',
          'deviceName': 'Pixel 8',
        }),
    platform: platform,
  );
}

PushPlatformInfo _platform({
  bool isIOS = false,
  bool isAndroid = false,
  bool isMacOS = false,
  bool isWindows = false,
  bool isLinux = false,
  bool isWeb = false,
}) {
  return PushPlatformInfo(
    isIOS: isIOS,
    isAndroid: isAndroid,
    isMacOS: isMacOS,
    isWindows: isWindows,
    isLinux: isLinux,
    isWeb: isWeb,
  );
}

DeviceInfoPlugin _mockDeviceInfoPlugin({
  AndroidDeviceInfo? androidDeviceInfo,
  IosDeviceInfo? iosDeviceInfo,
  MacOsDeviceInfo? macOsDeviceInfo,
  WindowsDeviceInfo? windowsDeviceInfo,
  LinuxDeviceInfo? linuxDeviceInfo,
  WebBrowserInfo? webBrowserInfo,
}) {
  return DeviceInfoPlugin.setMockInitialValues(
    androidDeviceInfo: androidDeviceInfo,
    iosDeviceInfo: iosDeviceInfo,
    macOsDeviceInfo: macOsDeviceInfo,
    windowsDeviceInfo: windowsDeviceInfo,
    linuxDeviceInfo: linuxDeviceInfo,
    webBrowserInfo: webBrowserInfo,
  );
}

AndroidDeviceInfo _androidInfo() {
  return AndroidDeviceInfo.fromMap({
    'version': {
      'baseOS': 'base',
      'sdkInt': 35,
      'release': '15',
      'codename': 'REL',
      'incremental': '1',
      'previewSdkInt': 0,
      'securityPatch': '2026-06-01',
    },
    'board': 'board',
    'bootloader': 'bootloader',
    'brand': 'Google',
    'device': 'device',
    'display': 'display',
    'fingerprint': 'fingerprint',
    'hardware': 'hardware',
    'host': 'host',
    'id': 'android-device-id',
    'manufacturer': 'Google',
    'model': 'Pixel 8',
    'product': 'product',
    'name': 'Pixel',
    'supported32BitAbis': <String>[],
    'supported64BitAbis': <String>['arm64-v8a'],
    'supportedAbis': <String>['arm64-v8a'],
    'tags': 'release-keys',
    'type': 'user',
    'isPhysicalDevice': true,
    'freeDiskSize': 1,
    'totalDiskSize': 2,
    'systemFeatures': <String>[],
    'serialNumber': 'serial',
    'isLowRamDevice': false,
    'physicalRamSize': 8192,
    'availableRamSize': 4096,
  });
}

IosDeviceInfo _iosInfo({String? identifierForVendor = 'ios-device-id'}) {
  return IosDeviceInfo.fromMap({
    'name': 'iPhone',
    'systemName': 'iOS',
    'systemVersion': '19.0',
    'model': 'iPhone',
    'modelName': 'iPhone 17',
    'localizedModel': 'iPhone',
    'identifierForVendor': identifierForVendor,
    'freeDiskSize': 1,
    'totalDiskSize': 2,
    'isPhysicalDevice': true,
    'physicalRamSize': 8192,
    'availableRamSize': 4096,
    'isiOSAppOnMac': false,
    'utsname': {
      'sysname': 'Darwin',
      'nodename': 'node',
      'release': 'release',
      'version': 'version',
      'machine': 'iPhone17,1',
    },
  });
}

MacOsDeviceInfo _macOsInfo({String? systemGUID = 'mac-guid'}) {
  return MacOsDeviceInfo.fromMap({
    'computerName': 'Studio Mac',
    'hostName': 'studio.local',
    'arch': 'arm64',
    'model': 'Mac16,2',
    'modelName': 'Mac Studio',
    'kernelVersion': 'Darwin',
    'osRelease': '26.0',
    'majorVersion': 26,
    'minorVersion': 0,
    'patchVersion': 0,
    'activeCPUs': 10,
    'memorySize': 64,
    'cpuFrequency': 3200,
    'systemGUID': systemGUID,
  });
}

WindowsDeviceInfo _windowsInfo() {
  return WindowsDeviceInfo(
    computerName: 'Workstation',
    numberOfCores: 12,
    systemMemoryInMegabytes: 32768,
    userName: 'tester',
    majorVersion: 10,
    minorVersion: 0,
    buildNumber: 22631,
    platformId: 2,
    csdVersion: '',
    servicePackMajor: 0,
    servicePackMinor: 0,
    suitMask: 0,
    productType: 1,
    reserved: 0,
    buildLab: '22631',
    buildLabEx: '22631.1',
    digitalProductId: Uint8List.fromList([1, 2, 3]),
    displayVersion: '23H2',
    editionId: 'Professional',
    installDate: DateTime(2024),
    productId: '00000-00000-00000-AA000',
    productName: 'Windows 11 Pro',
    registeredOwner: 'tester',
    releaseId: '2009',
    deviceId: 'windows-device-id',
  );
}

LinuxDeviceInfo _linuxInfo({String? machineId = 'linux-machine-id'}) {
  return LinuxDeviceInfo(
    name: 'Ubuntu',
    id: 'ubuntu',
    prettyName: 'Ubuntu 26.04 LTS',
    machineId: machineId,
  );
}

WebBrowserInfo _webBrowserInfo({String? vendor = 'Google Inc.'}) {
  return WebBrowserInfo(
    appCodeName: 'Mozilla',
    appName: 'Netscape',
    appVersion: '5.0',
    deviceMemory: 8,
    language: 'en-US',
    languages: const ['en-US'],
    platform: 'MacIntel',
    product: 'Gecko',
    productSub: '20030107',
    userAgent: 'Mozilla/5.0 AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
    vendor: vendor,
    vendorSub: '',
    maxTouchPoints: 0,
    hardwareConcurrency: 8,
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setupFirebaseCoreMocks();

  tearDown(() async {
    PushNotificationService.resetForTests();
    await CallService.instance.reset();
    debugDefaultTargetPlatformOverride = null;
  });

  test(
    'DeviceInfoProviderImpl maps platform info to backend identifiers',
    () async {
      expect(
        await DeviceInfoProviderImpl(
          _mockDeviceInfoPlugin(androidDeviceInfo: _androidInfo()),
        ).getDeviceInfo(_platform(isAndroid: true)),
        {'deviceId': 'android-device-id', 'deviceName': 'Google Pixel 8'},
      );
      expect(
        await DeviceInfoProviderImpl(
          _mockDeviceInfoPlugin(iosDeviceInfo: _iosInfo()),
        ).getDeviceInfo(_platform(isIOS: true)),
        {'deviceId': 'ios-device-id', 'deviceName': 'iPhone'},
      );
      expect(
        await DeviceInfoProviderImpl(
          _mockDeviceInfoPlugin(macOsDeviceInfo: _macOsInfo()),
        ).getDeviceInfo(_platform(isMacOS: true)),
        {'deviceId': 'mac-guid', 'deviceName': 'Studio Mac'},
      );
      expect(
        await DeviceInfoProviderImpl(
          _mockDeviceInfoPlugin(windowsDeviceInfo: _windowsInfo()),
        ).getDeviceInfo(_platform(isWindows: true)),
        {'deviceId': 'windows-device-id', 'deviceName': 'Workstation'},
      );
      expect(
        await DeviceInfoProviderImpl(
          _mockDeviceInfoPlugin(linuxDeviceInfo: _linuxInfo()),
        ).getDeviceInfo(_platform(isLinux: true)),
        {'deviceId': 'linux-machine-id', 'deviceName': 'Ubuntu 26.04 LTS'},
      );
      expect(
        await DeviceInfoProviderImpl(
          _mockDeviceInfoPlugin(webBrowserInfo: _webBrowserInfo()),
        ).getDeviceInfo(_platform(isWeb: true)),
        {
          'deviceId': 'Google Inc.',
          'deviceName': 'BrowserName.chrome MacIntel',
        },
      );
    },
  );

  test('DeviceInfoProviderImpl falls back for missing identifiers', () async {
    expect(
      await DeviceInfoProviderImpl(
        _mockDeviceInfoPlugin(
          iosDeviceInfo: _iosInfo(identifierForVendor: null),
        ),
      ).getDeviceInfo(_platform(isIOS: true)),
      {'deviceId': 'unknown', 'deviceName': 'iPhone'},
    );
    expect(
      await DeviceInfoProviderImpl(
        _mockDeviceInfoPlugin(macOsDeviceInfo: _macOsInfo(systemGUID: null)),
      ).getDeviceInfo(_platform(isMacOS: true)),
      {'deviceId': 'unknown', 'deviceName': 'Studio Mac'},
    );
    expect(
      await DeviceInfoProviderImpl(
        _mockDeviceInfoPlugin(linuxDeviceInfo: _linuxInfo(machineId: null)),
      ).getDeviceInfo(_platform(isLinux: true)),
      {'deviceId': 'unknown', 'deviceName': 'Ubuntu 26.04 LTS'},
    );
    expect(
      await DeviceInfoProviderImpl(
        _mockDeviceInfoPlugin(webBrowserInfo: _webBrowserInfo(vendor: null)),
      ).getDeviceInfo(_platform(isWeb: true)),
      {'deviceId': 'web-unknown', 'deviceName': 'BrowserName.chrome MacIntel'},
    );
    expect(await DeviceInfoProviderImpl().getDeviceInfo(_platform()), {
      'deviceId': 'unknown',
      'deviceName': 'Unknown Device',
    });
  });

  test('LocalNotificationsClientImpl forwards plugin calls', () async {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    final previousPlatform = _readLocalNotificationsPlatformOrNull();
    final platform = RecordingAndroidLocalNotificationsPlugin();
    FlutterLocalNotificationsPlatform.instance = platform;
    addTearDown(() {
      FlutterLocalNotificationsPlatform.instance =
          previousPlatform ?? AndroidFlutterLocalNotificationsPlugin();
    });

    final client = LocalNotificationsClientImpl(
      FlutterLocalNotificationsPlugin(),
    );
    void onNotification(NotificationResponse response) {}
    const initSettings = InitializationSettings(
      android: AndroidInitializationSettings('@mipmap/ic_launcher'),
    );
    const notificationDetails = NotificationDetails(
      android: AndroidNotificationDetails('default', 'Default'),
    );

    await client.initialize(
      initSettings,
      onDidReceiveNotificationResponse: onNotification,
    );
    await client.show(
      42,
      'Reminder',
      'Check the app',
      notificationDetails,
      payload: '{"route":"/home"}',
    );
    await client.requestAndroidPermissions();

    expect(platform.initializeCalls, 1);
    expect(
      platform.lastInitializationSettings?.defaultIcon,
      '@mipmap/ic_launcher',
    );
    expect(platform.lastResponseHandler, same(onNotification));
    expect(platform.showCalls, 1);
    expect(platform.lastId, 42);
    expect(platform.lastTitle, 'Reminder');
    expect(platform.lastBody, 'Check the app');
    expect(platform.lastNotificationDetails?.channelId, 'default');
    expect(platform.lastPayload, '{"route":"/home"}');
    expect(platform.permissionCalls, 1);
  });

  test(
    'background handler does not throw when Firebase is not initialized',
    () async {
      final message = RemoteMessage.fromMap({
        'messageId': 'test-message',
        'data': <String, dynamic>{},
      });

      await expectLater(firebaseMessagingBackgroundHandler(message), completes);
    },
  );

  test('background handler delegates call_end pushes to CallService', () async {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    final callKitClient = FakeCallKitClient();
    CallService.instance.setCallKitClientForTests(callKitClient);

    final message = RemoteMessage.fromMap({
      'messageId': 'background-call-end',
      'data': {'type': 'call_end', 'callId': 'call-42'},
    });

    await firebaseMessagingBackgroundHandler(message);

    expect(callKitClient.endedCalls, ['call-42']);
  });

  testWidgets('invokes navigation handler when route is present', (
    tester,
  ) async {
    final service = PushNotificationService();
    String? navigatedRoute;

    service.setNavigationHandler((route) {
      navigatedRoute = route;
    });

    service.handleNotificationData({'route': '/home/chat'});

    await tester.pump();

    expect(navigatedRoute, '/home/chat');
  });

  test('route notifications are ignored until a navigation handler is set', () {
    final messaging = FakeMessagingClient(token: 'token-123');
    final localNotifications = FakeLocalNotificationsClient();
    addTearDown(messaging.close);
    final service = PushNotificationService(
      dependencies: _dependencies(
        messaging: messaging,
        localNotifications: localNotifications,
      ),
    );

    expect(
      () => service.handleNotificationData({'route': '/home/chat'}),
      returnsNormally,
    );
  });

  test('returns the same default service instance', () {
    final service1 = PushNotificationService();
    final service2 = PushNotificationService();

    expect(identical(service1, service2), isTrue);
  });

  test('registers token when api client is available', () async {
    final messaging = FakeMessagingClient(token: 'token-123');
    final localNotifications = FakeLocalNotificationsClient();
    final deviceInfoProvider = FakeDeviceInfoProvider({
      'deviceId': 'device-1',
      'deviceName': 'Pixel 8',
    });
    addTearDown(messaging.close);

    final dependencies = PushNotificationDependencies(
      messaging: messaging,
      localNotifications: localNotifications,
      deviceInfoProvider: deviceInfoProvider,
      platform: const PushPlatformInfo(
        isIOS: false,
        isAndroid: true,
        isMacOS: false,
        isWindows: false,
        isLinux: false,
        isWeb: false,
      ),
    );
    final service = PushNotificationService(dependencies: dependencies);
    final apiClient = FakeApiClient();

    await service.setApiClient(apiClient);

    expect(apiClient.lastEndpoint, '/api/users/push-tokens');
    expect(apiClient.lastData?['token'], 'token-123');
    expect(apiClient.lastData?['deviceType'], 'ANDROID');
    expect(apiClient.lastData?['deviceIdentifier'], 'device-1');
    expect(apiClient.lastData?['deviceName'], 'Pixel 8');
    expect(apiClient.lastData?['pushType'], 'FCM');
  });

  test('unregisters token using id returned by registration', () async {
    final messaging = FakeMessagingClient(token: 'token-123');
    final localNotifications = FakeLocalNotificationsClient();
    final deviceInfoProvider = FakeDeviceInfoProvider({
      'deviceId': 'device-1',
      'deviceName': 'Pixel 8',
    });
    addTearDown(messaging.close);

    final dependencies = PushNotificationDependencies(
      messaging: messaging,
      localNotifications: localNotifications,
      deviceInfoProvider: deviceInfoProvider,
      platform: const PushPlatformInfo(
        isIOS: false,
        isAndroid: true,
        isMacOS: false,
        isWindows: false,
        isLinux: false,
        isWeb: false,
      ),
    );
    final service = PushNotificationService(dependencies: dependencies);
    final apiClient = FakeApiClient();

    await service.setApiClient(apiClient);
    await service.unregisterCurrentToken();

    expect(apiClient.lastDeleteEndpoint, '/api/users/push-tokens/push-token-1');
    expect(apiClient.lastGetEndpoint, isNull);
  });

  test(
    'looks up token id before unregistering when registration id is missing',
    () async {
      final messaging = FakeMessagingClient(token: 'token-123');
      final localNotifications = FakeLocalNotificationsClient();
      final deviceInfoProvider = FakeDeviceInfoProvider({
        'deviceId': 'device-1',
        'deviceName': 'Pixel 8',
      });
      addTearDown(messaging.close);

      final dependencies = PushNotificationDependencies(
        messaging: messaging,
        localNotifications: localNotifications,
        deviceInfoProvider: deviceInfoProvider,
        platform: const PushPlatformInfo(
          isIOS: false,
          isAndroid: true,
          isMacOS: false,
          isWindows: false,
          isLinux: false,
          isWeb: false,
        ),
      );
      final service = PushNotificationService(dependencies: dependencies);
      final apiClient = FakeApiClient()
        ..postResponse = {}
        ..getResponse = [
          {'id': 'other-token', 'token': 'other', 'pushType': 'FCM'},
          {'id': 'push-token-2', 'token': 'token-123', 'pushType': 'FCM'},
        ];

      await service.setApiClient(apiClient);
      await service.unregisterCurrentToken();

      expect(apiClient.lastGetEndpoint, '/api/users/push-tokens');
      expect(
        apiClient.lastDeleteEndpoint,
        '/api/users/push-tokens/push-token-2',
      );
    },
  );

  test(
    'does not use cached registration id after token refresh without id',
    () async {
      final messaging = FakeMessagingClient(token: 'token-old');
      final localNotifications = FakeLocalNotificationsClient();
      final deviceInfoProvider = FakeDeviceInfoProvider({
        'deviceId': 'device-1',
        'deviceName': 'Pixel 8',
      });
      addTearDown(messaging.close);

      final dependencies = PushNotificationDependencies(
        messaging: messaging,
        localNotifications: localNotifications,
        deviceInfoProvider: deviceInfoProvider,
        platform: const PushPlatformInfo(
          isIOS: false,
          isAndroid: true,
          isMacOS: false,
          isWindows: false,
          isLinux: false,
          isWeb: false,
        ),
      );
      final service = PushNotificationService(dependencies: dependencies);
      final apiClient = FakeApiClient()..postResponse = {'id': 'old-token-id'};

      await service.initialize();
      await service.setApiClient(apiClient);

      apiClient
        ..postResponse = {}
        ..getResponse = [
          {'id': 'old-token-id', 'token': 'token-old', 'pushType': 'FCM'},
          {'id': 'new-token-id', 'token': 'token-new', 'pushType': 'FCM'},
        ]
        ..lastGetEndpoint = null
        ..lastDeleteEndpoint = null;

      await messaging.addTokenRefresh('token-new');
      await service.unregisterCurrentToken();

      expect(apiClient.lastGetEndpoint, '/api/users/push-tokens');
      expect(
        apiClient.lastDeleteEndpoint,
        '/api/users/push-tokens/new-token-id',
      );
    },
  );

  test('does not register token when token is missing', () async {
    final messaging = FakeMessagingClient();
    final localNotifications = FakeLocalNotificationsClient();
    final deviceInfoProvider = FakeDeviceInfoProvider({
      'deviceId': 'device-1',
      'deviceName': 'Pixel 8',
    });
    addTearDown(messaging.close);

    final dependencies = PushNotificationDependencies(
      messaging: messaging,
      localNotifications: localNotifications,
      deviceInfoProvider: deviceInfoProvider,
      platform: const PushPlatformInfo(
        isIOS: false,
        isAndroid: true,
        isMacOS: false,
        isWindows: false,
        isLinux: false,
        isWeb: false,
      ),
    );
    final service = PushNotificationService(dependencies: dependencies);
    final apiClient = FakeApiClient();

    await service.setApiClient(apiClient);

    expect(apiClient.lastEndpoint, isNull);
  });

  testWidgets('initialize shows local notification for foreground message', (
    tester,
  ) async {
    final messaging = FakeMessagingClient(token: 'token-123');
    final localNotifications = FakeLocalNotificationsClient();
    final deviceInfoProvider = FakeDeviceInfoProvider({
      'deviceId': 'device-1',
      'deviceName': 'Pixel 8',
    });
    addTearDown(messaging.close);

    final dependencies = PushNotificationDependencies(
      messaging: messaging,
      localNotifications: localNotifications,
      deviceInfoProvider: deviceInfoProvider,
      platform: const PushPlatformInfo(
        isIOS: false,
        isAndroid: true,
        isMacOS: false,
        isWindows: false,
        isLinux: false,
        isWeb: false,
      ),
    );
    final service = PushNotificationService(dependencies: dependencies);

    await service.initialize();

    messaging.addForegroundMessage(
      RemoteMessage.fromMap({
        'messageId': 'msg-1',
        'notification': {'title': 'Hello', 'body': 'World'},
        'data': {'route': '/home'},
      }),
    );

    await tester.pump();

    expect(localNotifications.showCalls, 1);
    expect(localNotifications.lastTitle, 'Hello');
    expect(localNotifications.lastBody, 'World');
  });

  testWidgets(
    'foreground call messages are delegated to CallService without local notification',
    (tester) async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      try {
        await CallService.instance.reset();
        final callKitClient = FakeCallKitClient();
        CallService.instance.setCallKitClientForTests(callKitClient);
        final messaging = FakeMessagingClient(token: 'token-123');
        final localNotifications = FakeLocalNotificationsClient();
        addTearDown(messaging.close);
        final service = PushNotificationService(
          dependencies: _dependencies(
            messaging: messaging,
            localNotifications: localNotifications,
          ),
        );

        await service.initialize();

        messaging.addForegroundMessage(
          RemoteMessage.fromMap({
            'messageId': 'call-msg',
            'notification': {'title': 'Incoming call', 'body': 'Ada'},
            'data': {
              'type': 'call',
              'callId': 'call-1',
              'callerName': 'Ada',
              'isVideo': '1',
            },
          }),
        );
        await tester.pump();
        await tester.pump();

        expect(localNotifications.showCalls, 0);
        expect(callKitClient.shownCalls, hasLength(1));
        expect(callKitClient.shownCalls.single.id, 'call-1');
        expect(callKitClient.shownCalls.single.nameCaller, 'Ada');
        expect(callKitClient.shownCalls.single.type, 1);
      } finally {
        debugDefaultTargetPlatformOverride = null;
      }
    },
  );

  testWidgets('opened call_end notifications are delegated to CallService', (
    tester,
  ) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    try {
      await CallService.instance.reset();
      final callKitClient = FakeCallKitClient();
      CallService.instance.setCallKitClientForTests(callKitClient);
      final messaging = FakeMessagingClient(token: 'token-123');
      final localNotifications = FakeLocalNotificationsClient();
      addTearDown(messaging.close);
      final service = PushNotificationService(
        dependencies: _dependencies(
          messaging: messaging,
          localNotifications: localNotifications,
        ),
      );

      await service.initialize();

      messaging.addOpenedMessage(
        RemoteMessage.fromMap({
          'messageId': 'opened-call-end',
          'data': {'type': 'call_end', 'callId': 'call-1'},
        }),
      );
      await tester.pump();
      await tester.pump();

      expect(callKitClient.endedCalls, ['call-1']);
    } finally {
      debugDefaultTargetPlatformOverride = null;
    }
  });

  test('initialize is idempotent', () async {
    final messaging = FakeMessagingClient(token: 'token-123');
    final localNotifications = FakeLocalNotificationsClient();
    final deviceInfoProvider = FakeDeviceInfoProvider({
      'deviceId': 'device-1',
      'deviceName': 'Pixel 8',
    });
    addTearDown(messaging.close);

    final dependencies = PushNotificationDependencies(
      messaging: messaging,
      localNotifications: localNotifications,
      deviceInfoProvider: deviceInfoProvider,
      platform: const PushPlatformInfo(
        isIOS: false,
        isAndroid: true,
        isMacOS: false,
        isWindows: false,
        isLinux: false,
        isWeb: false,
      ),
    );
    final service = PushNotificationService(dependencies: dependencies);

    await service.initialize();
    await service.initialize();

    expect(localNotifications.initializeCalls, 1);
    expect(localNotifications.androidPermissionCalls, 1);
  });

  test(
    'initialize contains local notification initialization failures',
    () async {
      final messaging = FakeMessagingClient(token: 'token-123');
      final localNotifications = FakeLocalNotificationsClient()
        ..initializeError = StateError('local notifications unavailable');
      addTearDown(messaging.close);
      final service = PushNotificationService(
        dependencies: _dependencies(
          messaging: messaging,
          localNotifications: localNotifications,
        ),
      );

      await service.initialize();

      expect(localNotifications.initializeCalls, 1);
      expect(localNotifications.androidPermissionCalls, 0);
      expect(service.currentToken, isNull);
    },
  );

  test('initialize requests permission for iOS platforms', () async {
    final messaging = FakeMessagingClient(token: 'token-123');
    final localNotifications = FakeLocalNotificationsClient();
    final deviceInfoProvider = FakeDeviceInfoProvider({
      'deviceId': 'device-1',
      'deviceName': 'iPhone',
    });
    addTearDown(messaging.close);

    final dependencies = PushNotificationDependencies(
      messaging: messaging,
      localNotifications: localNotifications,
      deviceInfoProvider: deviceInfoProvider,
      platform: const PushPlatformInfo(
        isIOS: true,
        isAndroid: false,
        isMacOS: false,
        isWindows: false,
        isLinux: false,
        isWeb: false,
      ),
    );
    final service = PushNotificationService(dependencies: dependencies);

    await service.initialize();

    expect(messaging.permissionRequests, 1);
    expect(localNotifications.androidPermissionCalls, 0);
  });

  test('initialize requests Android notification permissions', () async {
    final messaging = FakeMessagingClient(token: 'token-123');
    final localNotifications = FakeLocalNotificationsClient();
    final deviceInfoProvider = FakeDeviceInfoProvider({
      'deviceId': 'device-1',
      'deviceName': 'Pixel',
    });
    addTearDown(messaging.close);

    final dependencies = PushNotificationDependencies(
      messaging: messaging,
      localNotifications: localNotifications,
      deviceInfoProvider: deviceInfoProvider,
      platform: const PushPlatformInfo(
        isIOS: false,
        isAndroid: true,
        isMacOS: false,
        isWindows: false,
        isLinux: false,
        isWeb: false,
      ),
    );
    final service = PushNotificationService(dependencies: dependencies);

    await service.initialize();

    expect(localNotifications.androidPermissionCalls, 1);
  });

  test('registerTokenIfAvailable tolerates missing API client', () async {
    final messaging = FakeMessagingClient(token: 'token-123');
    final localNotifications = FakeLocalNotificationsClient();
    addTearDown(messaging.close);
    final service = PushNotificationService(
      dependencies: _dependencies(
        messaging: messaging,
        localNotifications: localNotifications,
      ),
    );

    await service.initialize();
    await expectLater(service.registerTokenIfAvailable(), completes);

    expect(service.currentToken, 'token-123');
  });

  test('initialize navigates from initial notification message', () async {
    final messaging = FakeMessagingClient(
      token: 'token-123',
      initialMessage: RemoteMessage.fromMap({
        'messageId': 'initial-message',
        'data': {'route': '/home/settings/faq'},
      }),
    );
    final localNotifications = FakeLocalNotificationsClient();
    addTearDown(messaging.close);
    final service = PushNotificationService(
      dependencies: _dependencies(
        messaging: messaging,
        localNotifications: localNotifications,
      ),
    );
    String? route;
    service.setNavigationHandler((value) {
      route = value;
    });

    await service.initialize();

    expect(route, '/home/settings/faq');
  });

  test('local notification tap parses payload and ignores bad json', () async {
    final messaging = FakeMessagingClient(token: 'token-123');
    final localNotifications = FakeLocalNotificationsClient();
    addTearDown(messaging.close);
    final service = PushNotificationService(
      dependencies: _dependencies(
        messaging: messaging,
        localNotifications: localNotifications,
      ),
    );
    String? route;
    service.setNavigationHandler((value) {
      route = value;
    });

    await service.initialize();

    localNotifications.lastResponseHandler?.call(
      const NotificationResponse(
        notificationResponseType: NotificationResponseType.selectedNotification,
        payload: '{"route":"/home/payments"}',
      ),
    );
    localNotifications.lastResponseHandler?.call(
      const NotificationResponse(
        notificationResponseType: NotificationResponseType.selectedNotification,
        payload: '{bad json',
      ),
    );

    expect(route, '/home/payments');
  });

  testWidgets('defers navigation while a frame is building', (tester) async {
    final messaging = FakeMessagingClient(token: 'token-123');
    final localNotifications = FakeLocalNotificationsClient();
    addTearDown(messaging.close);
    final service = PushNotificationService(
      dependencies: _dependencies(
        messaging: messaging,
        localNotifications: localNotifications,
      ),
    );
    String? route;
    service.setNavigationHandler((value) {
      route = value;
    });
    var sent = false;

    await tester.pumpWidget(
      Builder(
        builder: (_) {
          if (!sent) {
            sent = true;
            service.handleNotificationData({'route': '/home/profile'});
          }
          return const SizedBox.shrink();
        },
      ),
    );

    expect(route, '/home/profile');
  });

  testWidgets('deferred navigation handler errors are contained', (
    tester,
  ) async {
    final messaging = FakeMessagingClient(token: 'token-123');
    final localNotifications = FakeLocalNotificationsClient();
    addTearDown(messaging.close);
    final service = PushNotificationService(
      dependencies: _dependencies(
        messaging: messaging,
        localNotifications: localNotifications,
      ),
    );
    service.setNavigationHandler((_) {
      throw StateError('router unavailable');
    });

    await tester.pumpWidget(
      Builder(
        builder: (_) {
          service.handleNotificationData({'route': '/home/profile'});
          return const SizedBox.shrink();
        },
      ),
    );
    await tester.pump();

    expect(tester.takeException(), isNull);
  });

  test('navigation handler errors are contained', () {
    final service = PushNotificationService(
      dependencies: _dependencies(
        messaging: FakeMessagingClient(token: 'token-123'),
        localNotifications: FakeLocalNotificationsClient(),
      ),
    );
    service.setNavigationHandler((_) {
      throw StateError('router unavailable');
    });

    expect(
      () => service.handleNotificationData({'route': '/home'}),
      returnsNormally,
    );
  });

  test('token retrieval errors keep registration from running', () async {
    final messaging = FakeMessagingClient()
      ..getTokenError = StateError('token unavailable');
    final localNotifications = FakeLocalNotificationsClient();
    addTearDown(messaging.close);
    final service = PushNotificationService(
      dependencies: _dependencies(
        messaging: messaging,
        localNotifications: localNotifications,
      ),
    );
    final apiClient = FakeApiClient();

    await service.setApiClient(apiClient);

    expect(apiClient.lastEndpoint, isNull);
    expect(service.currentToken, isNull);
  });

  test('backend registration errors are contained', () async {
    final messaging = FakeMessagingClient(token: 'token-123');
    final localNotifications = FakeLocalNotificationsClient();
    addTearDown(messaging.close);
    final service = PushNotificationService(
      dependencies: _dependencies(
        messaging: messaging,
        localNotifications: localNotifications,
      ),
    );
    final apiClient = FakeApiClient()
      ..postError = StateError('backend unavailable');

    await service.setApiClient(apiClient);

    expect(apiClient.lastEndpoint, isNull);
  });

  test('unregisterCurrentToken returns when no API client is configured', () {
    final service = PushNotificationService(
      dependencies: _dependencies(
        messaging: FakeMessagingClient(token: 'token-123'),
        localNotifications: FakeLocalNotificationsClient(),
      ),
    );

    expect(service.unregisterCurrentToken(), completes);
  });

  test(
    'unregisterCurrentToken fetches token before lookup when token appears late',
    () async {
      final messaging = FakeMessagingClient();
      final localNotifications = FakeLocalNotificationsClient();
      addTearDown(messaging.close);
      final service = PushNotificationService(
        dependencies: _dependencies(
          messaging: messaging,
          localNotifications: localNotifications,
        ),
      );
      final apiClient = FakeApiClient()
        ..getResponse = [
          {'id': 'late token/id', 'token': 'late-token', 'pushType': 'FCM'},
        ];

      await service.setApiClient(apiClient);
      messaging.token = 'late-token';
      await service.unregisterCurrentToken();

      expect(apiClient.lastGetEndpoint, '/api/users/push-tokens');
      expect(
        apiClient.lastDeleteEndpoint,
        '/api/users/push-tokens/late%20token%2Fid',
      );
    },
  );

  test(
    'unregisterCurrentToken returns when token lookup finds no match',
    () async {
      final messaging = FakeMessagingClient(token: 'token-123');
      final localNotifications = FakeLocalNotificationsClient();
      addTearDown(messaging.close);
      final service = PushNotificationService(
        dependencies: _dependencies(
          messaging: messaging,
          localNotifications: localNotifications,
        ),
      );
      final apiClient = FakeApiClient()
        ..postResponse = {}
        ..getResponse = [
          'not-a-token-map',
          {'id': 'apns-token', 'token': 'token-123', 'pushType': 'APNS'},
          {'id': 'other-token', 'token': 'other-token', 'pushType': 'FCM'},
        ];

      await service.setApiClient(apiClient);
      await service.unregisterCurrentToken();

      expect(apiClient.lastGetEndpoint, '/api/users/push-tokens');
      expect(apiClient.lastDeleteEndpoint, isNull);
    },
  );

  test('unregisterCurrentToken contains token lookup errors', () async {
    final messaging = FakeMessagingClient(token: 'token-123');
    final localNotifications = FakeLocalNotificationsClient();
    addTearDown(messaging.close);
    final service = PushNotificationService(
      dependencies: _dependencies(
        messaging: messaging,
        localNotifications: localNotifications,
      ),
    );
    final apiClient = FakeApiClient()
      ..postResponse = {}
      ..getError = StateError('lookup failed');

    await service.setApiClient(apiClient);
    await service.unregisterCurrentToken();

    expect(apiClient.lastGetEndpoint, isNull);
    expect(apiClient.lastDeleteEndpoint, isNull);
  });

  test(
    'unregisterCurrentToken accepts token lookup without push type',
    () async {
      final messaging = FakeMessagingClient(token: 'token-123');
      final localNotifications = FakeLocalNotificationsClient();
      addTearDown(messaging.close);
      final service = PushNotificationService(
        dependencies: _dependencies(
          messaging: messaging,
          localNotifications: localNotifications,
        ),
      );
      final apiClient = FakeApiClient()
        ..postResponse = {}
        ..getResponse = [
          {'id': 'token-without-type', 'token': 'token-123'},
        ];

      await service.setApiClient(apiClient);
      await service.unregisterCurrentToken();

      expect(
        apiClient.lastDeleteEndpoint,
        '/api/users/push-tokens/token-without-type',
      );
    },
  );

  test('unregisterCurrentToken contains delete errors', () async {
    final messaging = FakeMessagingClient(token: 'token-123');
    final localNotifications = FakeLocalNotificationsClient();
    addTearDown(messaging.close);
    final service = PushNotificationService(
      dependencies: _dependencies(
        messaging: messaging,
        localNotifications: localNotifications,
      ),
    );
    final apiClient = FakeApiClient()
      ..deleteError = StateError('delete failed');

    await service.setApiClient(apiClient);
    await service.unregisterCurrentToken();

    expect(apiClient.lastDeleteEndpoint, isNull);
  });

  test(
    'FirebaseMessagingClientImpl forwards Firebase Messaging calls',
    () async {
      try {
        await Firebase.initializeApp();
      } on FirebaseException catch (error) {
        if (error.code != 'duplicate-app') {
          rethrow;
        }
      }

      final previousPlatform =
          messaging_platform.FirebaseMessagingPlatform.instance;
      final platform = RecordingFirebaseMessagingPlatform();
      messaging_platform.FirebaseMessagingPlatform.instance = platform;
      addTearDown(() async {
        messaging_platform.FirebaseMessagingPlatform.instance =
            previousPlatform;
        await platform.close();
      });

      final client = FirebaseMessagingClientImpl();

      final foregroundFuture = client.onMessage.first;
      messaging_platform.FirebaseMessagingPlatform.onMessage.add(
        const RemoteMessage(messageId: 'foreground'),
      );
      expect((await foregroundFuture).messageId, 'foreground');

      final openedFuture = client.onMessageOpenedApp.first;
      messaging_platform.FirebaseMessagingPlatform.onMessageOpenedApp.add(
        const RemoteMessage(messageId: 'opened'),
      );
      expect((await openedFuture).messageId, 'opened');

      final tokenRefreshFuture = client.onTokenRefresh.first;
      platform.tokenRefreshController.add('refreshed-token');
      expect(await tokenRefreshFuture, 'refreshed-token');

      expect((await client.getInitialMessage())?.messageId, 'initial');
      expect(await client.getToken(), 'fcm-token');

      await client.requestPermission(
        alert: false,
        badge: false,
        sound: false,
        provisional: true,
      );
      expect(platform.permissionRequests, 1);
      expect(platform.lastPermissionRequest, {
        'alert': false,
        'badge': false,
        'sound': false,
        'provisional': true,
      });
    },
  );
}
