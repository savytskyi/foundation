import 'dart:async';
import 'dart:convert';
import 'dart:math' show max;
import 'package:device_info_plus/device_info_plus.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart' show SchedulerBinding, SchedulerPhase;
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/call_service.dart';
import 'package:flutter_app/firebase_options.dart';
import 'package:flutter_app/utils/app_logger.dart' show AppLogger;
import 'package:flutter_app/utils/platform_helpers.dart';

class PushPlatformInfo {
  final bool isIOS;
  final bool isAndroid;
  final bool isMacOS;
  final bool isWindows;
  final bool isLinux;
  final bool isWeb;

  const PushPlatformInfo({
    required this.isIOS,
    required this.isAndroid,
    required this.isMacOS,
    required this.isWindows,
    required this.isLinux,
    required this.isWeb,
  });

  factory PushPlatformInfo.current() {
    return PushPlatformInfo(
      isIOS: PlatformHelper.isIOS,
      isAndroid: PlatformHelper.isAndroid,
      isMacOS: PlatformHelper.isMacOS,
      isWindows: PlatformHelper.isWindows,
      isLinux: PlatformHelper.isLinux,
      isWeb: kIsWeb,
    );
  }
}

abstract class FirebaseMessagingClient {
  Stream<RemoteMessage> get onMessage;
  Stream<RemoteMessage> get onMessageOpenedApp;
  Stream<String> get onTokenRefresh;
  Future<RemoteMessage?> getInitialMessage();
  Future<String?> getToken();
  Future<void> requestPermission({
    bool alert = true,
    bool badge = true,
    bool sound = true,
    bool provisional = false,
  });
}

class FirebaseMessagingClientImpl implements FirebaseMessagingClient {
  FirebaseMessaging get _messaging => FirebaseMessaging.instance;

  @override
  Stream<RemoteMessage> get onMessage => FirebaseMessaging.onMessage;

  @override
  Stream<RemoteMessage> get onMessageOpenedApp =>
      FirebaseMessaging.onMessageOpenedApp;

  @override
  Stream<String> get onTokenRefresh => _messaging.onTokenRefresh;

  @override
  Future<RemoteMessage?> getInitialMessage() => _messaging.getInitialMessage();

  @override
  Future<String?> getToken() => _messaging.getToken();

  @override
  Future<void> requestPermission({
    bool alert = true,
    bool badge = true,
    bool sound = true,
    bool provisional = false,
  }) async {
    await _messaging.requestPermission(
      alert: alert,
      badge: badge,
      sound: sound,
      provisional: provisional,
    );
  }
}

abstract class LocalNotificationsClient {
  Future<void> initialize(
    InitializationSettings settings, {
    void Function(NotificationResponse response)?
    onDidReceiveNotificationResponse,
  });

  Future<void> show(
    int id,
    String? title,
    String? body,
    NotificationDetails notificationDetails, {
    String? payload,
  });

  Future<void> requestAndroidPermissions();
}

class LocalNotificationsClientImpl implements LocalNotificationsClient {
  final FlutterLocalNotificationsPlugin _plugin;

  LocalNotificationsClientImpl([FlutterLocalNotificationsPlugin? plugin])
    : _plugin = plugin ?? FlutterLocalNotificationsPlugin();

  @override
  Future<void> initialize(
    InitializationSettings settings, {
    void Function(NotificationResponse response)?
    onDidReceiveNotificationResponse,
  }) async {
    await _plugin.initialize(
      settings,
      onDidReceiveNotificationResponse: onDidReceiveNotificationResponse,
    );
  }

  @override
  Future<void> show(
    int id,
    String? title,
    String? body,
    NotificationDetails notificationDetails, {
    String? payload,
  }) async {
    await _plugin.show(id, title, body, notificationDetails, payload: payload);
  }

  @override
  Future<void> requestAndroidPermissions() async {
    await _plugin
        .resolvePlatformSpecificImplementation<
          AndroidFlutterLocalNotificationsPlugin
        >()
        ?.requestNotificationsPermission();
  }
}

abstract class DeviceInfoProvider {
  Future<Map<String, String>> getDeviceInfo(PushPlatformInfo platform);
}

class DeviceInfoProviderImpl implements DeviceInfoProvider {
  final DeviceInfoPlugin _deviceInfo;

  DeviceInfoProviderImpl([DeviceInfoPlugin? deviceInfo])
    : _deviceInfo = deviceInfo ?? DeviceInfoPlugin();

  @override
  Future<Map<String, String>> getDeviceInfo(PushPlatformInfo platform) async {
    if (platform.isIOS) {
      final iosInfo = await _deviceInfo.iosInfo;
      return {
        'deviceId': iosInfo.identifierForVendor ?? 'unknown',
        'deviceName': iosInfo.name,
      };
    } else if (platform.isAndroid) {
      final androidInfo = await _deviceInfo.androidInfo;
      return {
        'deviceId': androidInfo.id,
        'deviceName': '${androidInfo.brand} ${androidInfo.model}',
      };
    } else if (platform.isMacOS) {
      final macInfo = await _deviceInfo.macOsInfo;
      return {
        'deviceId': macInfo.systemGUID ?? 'unknown',
        'deviceName': macInfo.computerName,
      };
    } else if (platform.isWindows) {
      final windowsInfo = await _deviceInfo.windowsInfo;
      return {
        'deviceId': windowsInfo.deviceId,
        'deviceName': windowsInfo.computerName,
      };
    } else if (platform.isLinux) {
      final linuxInfo = await _deviceInfo.linuxInfo;
      return {
        'deviceId': linuxInfo.machineId ?? 'unknown',
        'deviceName': linuxInfo.prettyName,
      };
    } else if (platform.isWeb) {
      final webInfo = await _deviceInfo.webBrowserInfo;
      return {
        'deviceId': webInfo.vendor ?? 'web-unknown',
        'deviceName': '${webInfo.browserName} ${webInfo.platform}',
      };
    }

    return {'deviceId': 'unknown', 'deviceName': 'Unknown Device'};
  }
}

class PushNotificationDependencies {
  final FirebaseMessagingClient messaging;
  final LocalNotificationsClient localNotifications;
  final DeviceInfoProvider deviceInfoProvider;
  final PushPlatformInfo platform;

  /// False when the build has no Firebase settings.
  final bool Function() isAvailable;

  const PushNotificationDependencies({
    required this.messaging,
    required this.localNotifications,
    required this.deviceInfoProvider,
    required this.platform,
    this.isAvailable = _always,
  });

  static bool _always() => true;

  factory PushNotificationDependencies.defaults() {
    return PushNotificationDependencies(
      messaging: FirebaseMessagingClientImpl(),
      localNotifications: LocalNotificationsClientImpl(),
      deviceInfoProvider: DeviceInfoProviderImpl(),
      platform: PushPlatformInfo.current(),
      isAvailable: () => Firebase.apps.isNotEmpty,
    );
  }
}

String resolveDeviceType(PushPlatformInfo platform) {
  if (platform.isIOS) return 'IOS';
  if (platform.isAndroid) return 'ANDROID';
  return 'WEB';
}

class PushNotificationService {
  static PushNotificationService? _instance;

  final PushNotificationDependencies _deps;
  ApiClient? _apiClient;
  String? _currentToken;
  String? _registeredTokenId;
  String? _registeredTokenValue;
  void Function(String route)? _onNavigate;
  bool _isInitialized = false;
  int _lastNotificationId = 0;
  final List<StreamSubscription<Object?>> _subscriptions = [];

  PushNotificationService._internal(this._deps);

  factory PushNotificationService({
    PushNotificationDependencies? dependencies,
  }) {
    if (dependencies == null) {
      return _instance ??= PushNotificationService._internal(
        PushNotificationDependencies.defaults(),
      );
    }

    return PushNotificationService._internal(dependencies);
  }

  static void resetForTests() {
    _instance = null;
  }

  FirebaseMessagingClient get _firebaseMessaging => _deps.messaging;
  LocalNotificationsClient get _localNotifications => _deps.localNotifications;

  void setNavigationHandler(void Function(String route) handler) {
    _onNavigate = handler;
  }

  @visibleForTesting
  void handleNotificationData(Map<String, dynamic> data) {
    _navigateFromNotification(data);
  }

  Future<void> setApiClient(ApiClient apiClient) async {
    _apiClient = apiClient;
    if (!_deps.isAvailable()) return;

    // If we don't have a token yet, try to get it first
    if (_currentToken == null) {
      await _getToken();
    }

    // Register token if we have one now
    await registerTokenIfAvailable();
  }

  Future<void> initialize() async {
    if (_isInitialized || !_deps.isAvailable()) return;
    _isInitialized = true; // Also while running, so listeners exist only once.

    try {
      await _initializeLocalNotifications();
      await _requestPermissions();
      await _configureFirebaseMessaging();
      await _getToken(); // Just get token, don't register yet
    } catch (e) {
      _isInitialized = false;
      for (final subscription in _subscriptions) {
        unawaited(subscription.cancel());
      }
      _subscriptions.clear();
      AppLogger.logError('PushNotificationService.initialize', e);
    }
  }

  Future<void> registerTokenIfAvailable() async {
    final token = _currentToken;
    if (token != null && _apiClient != null) {
      await _registerTokenWithBackend(token);
    } else {
      AppLogger.logDebug(
        'PushNotificationService.registerTokenIfAvailable',
        message: 'Not registered: no ${token == null ? 'token' : 'API client'}',
      );
    }
  }

  Future<void> _initializeLocalNotifications() async {
    const androidSettings = AndroidInitializationSettings(
      '@mipmap/ic_launcher',
    );
    const iosSettings = DarwinInitializationSettings(
      requestSoundPermission: true,
      requestBadgePermission: true,
      requestAlertPermission: true,
    );

    const initSettings = InitializationSettings(
      android: androidSettings,
      iOS: iosSettings,
      macOS: iosSettings,
    );

    await _localNotifications.initialize(
      initSettings,
      onDidReceiveNotificationResponse: _onLocalNotificationTapped,
    );
  }

  Future<void> _requestPermissions() async {
    if (_deps.platform.isIOS || _deps.platform.isMacOS) {
      await _firebaseMessaging.requestPermission(
        alert: true,
        badge: true,
        sound: true,
        provisional: false,
      );
    }

    if (_deps.platform.isAndroid) {
      await _localNotifications.requestAndroidPermissions();
    }
  }

  Future<void> _configureFirebaseMessaging() async {
    _subscriptions
      ..add(_firebaseMessaging.onMessage.listen(_handleForegroundMessage))
      ..add(
        _firebaseMessaging.onMessageOpenedApp.listen(_handleNotificationTap),
      )
      ..add(_firebaseMessaging.onTokenRefresh.listen(_onTokenRefresh));

    // Handle notification when app is launched from terminated state
    final initialMessage = await _firebaseMessaging.getInitialMessage();
    if (initialMessage != null) {
      _handleNotificationTap(initialMessage);
    }
  }

  Future<void> _handleForegroundMessage(RemoteMessage message) async {
    final notification = message.notification;
    final data = message.data;

    if (data['type'] == 'call' || data['type'] == 'call_end') {
      await CallService.instance.handleIncomingPush(data);
      return;
    }

    if (notification != null) {
      await _showLocalNotification(
        title: notification.title ?? 'New Message',
        body: notification.body ?? '',
        payload: jsonEncode(data),
      );
    }
  }

  Future<void> _showLocalNotification({
    required String title,
    required String body,
    String? payload,
  }) async {
    const androidDetails = AndroidNotificationDetails(
      'default_channel',
      'Default Channel',
      channelDescription: 'Default notification channel',
      importance: Importance.high,
      priority: Priority.high,
    );

    const iosDetails = DarwinNotificationDetails(
      presentAlert: true,
      presentBadge: true,
      presentSound: true,
    );

    const notificationDetails = NotificationDetails(
      android: androidDetails,
      iOS: iosDetails,
      macOS: iosDetails,
    );

    await _localNotifications.show(
      _nextNotificationId(),
      title,
      body,
      notificationDetails,
      payload: payload,
    );
  }

  /// Unique also for several messages within one second: a notification with a
  /// known id replaces the earlier one.
  int _nextNotificationId() {
    final seconds = DateTime.now().millisecondsSinceEpoch ~/ 1000;
    return _lastNotificationId = max(seconds, _lastNotificationId + 1);
  }

  void _handleNotificationTap(RemoteMessage message) {
    if (message.data['type'] == 'call' || message.data['type'] == 'call_end') {
      CallService.instance.handleIncomingPush(message.data);
      return;
    }
    _navigateFromNotification(message.data);
  }

  void _onLocalNotificationTapped(NotificationResponse response) {
    if (response.payload != null) {
      try {
        final data = jsonDecode(response.payload!);
        _navigateFromNotification(data);
      } catch (e) {
        AppLogger.logError('PushNotificationService.payload', e);
      }
    }
  }

  void _navigateFromNotification(Map<String, dynamic> data) {
    final route = data['route'];
    if (route is! String) return;

    if (SchedulerBinding.instance.schedulerPhase == SchedulerPhase.idle) {
      _openRoute(route);
    } else {
      WidgetsBinding.instance.addPostFrameCallback((_) => _openRoute(route));
    }
  }

  void _openRoute(String route) {
    try {
      _onNavigate?.call(route);
    } catch (e) {
      AppLogger.logError('PushNotificationService._openRoute', e);
    }
  }

  Future<void> _getToken() async {
    try {
      _currentToken = await _firebaseMessaging.getToken();
      if (_currentToken != null) {
        AppLogger.logSuccess(
          'PushNotificationService._getToken',
          message: 'FCM token retrieved',
        );
      } else {
        AppLogger.logDebug(
          'PushNotificationService._getToken',
          message: 'No FCM token. Check the Firebase settings.',
        );
      }
    } catch (e) {
      AppLogger.logError('PushNotificationService._getToken', e);
    }
  }

  Future<void> _onTokenRefresh(String token) async {
    _currentToken = token;
    await registerTokenIfAvailable();
  }

  Future<void> _registerTokenWithBackend(String token) async {
    try {
      final deviceInfo = await _deps.deviceInfoProvider.getDeviceInfo(
        _deps.platform,
      );

      final response = await _apiClient!.post(
        '/api/users/push-tokens',
        data: {
          'token': token,
          'deviceType': resolveDeviceType(_deps.platform),
          'deviceIdentifier': deviceInfo['deviceId'],
          'deviceName': deviceInfo['deviceName'],
          'pushType': 'FCM',
        },
      );
      _registeredTokenId = _readTokenId(response);
      _registeredTokenValue = _registeredTokenId == null ? null : token;

      AppLogger.logSuccess(
        'PushNotificationService._registerTokenWithBackend',
        message: 'Push token registered successfully',
      );
    } catch (e) {
      AppLogger.logError(
        'PushNotificationService._registerTokenWithBackend',
        e,
      );
    }
  }

  Future<void> unregisterCurrentToken() async {
    final apiClient = _apiClient;
    if (!_deps.isAvailable()) return;
    if (apiClient == null) {
      return;
    }

    try {
      if (_currentToken == null) {
        await _getToken();
      }

      final registeredTokenId = _registeredTokenValue == _currentToken
          ? _registeredTokenId
          : null;
      final tokenId = registeredTokenId ?? await _findRegisteredTokenId();
      if (tokenId == null) {
        return;
      }

      await apiClient.delete(
        '/api/users/push-tokens/${Uri.encodeComponent(tokenId)}',
      );
      _registeredTokenId = null;
      _registeredTokenValue = null;

      AppLogger.logSuccess(
        'PushNotificationService.unregisterCurrentToken',
        message: 'Push token unregistered successfully',
      );
    } catch (e) {
      AppLogger.logError('PushNotificationService.unregisterCurrentToken', e);
    }
  }

  Future<String?> _findRegisteredTokenId() async {
    final apiClient = _apiClient;
    final currentToken = _currentToken;
    if (apiClient == null || currentToken == null) return null;

    try {
      final response = await apiClient.get('/api/users/push-tokens');
      if (response is! List) return null;

      for (final item in response) {
        if (item is! Map) continue;
        if (item['token'] != currentToken) continue;
        final pushType = item['pushType']?.toString();
        if (pushType != null && pushType != 'FCM') continue;
        return item['id']?.toString();
      }
    } catch (e) {
      AppLogger.logError('PushNotificationService._findRegisteredTokenId', e);
    }

    return null;
  }

  String? _readTokenId(dynamic response) {
    if (response is Map) {
      return response['id']?.toString();
    }
    return null;
  }

  String? get currentToken => _currentToken;
}

// Background message handler (must be top-level function)
@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  try {
    if (!kIsWeb && Firebase.apps.isEmpty) {
      await Firebase.initializeApp(options: FirebaseConfig.currentPlatform);
    }
  } catch (e) {
    AppLogger.logError('firebaseMessagingBackgroundHandler', e);
  }
  if (message.data['type'] == 'call' || message.data['type'] == 'call_end') {
    await CallService.instance.handleIncomingPush(message.data);
  }
}
