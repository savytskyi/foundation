import 'dart:async';
import 'dart:io';

import 'package:appsflyer_sdk/appsflyer_sdk.dart';
import 'package:flutter/foundation.dart' show kDebugMode, visibleForTesting;
import 'package:flutter_app/config/app_constants.dart';
import 'package:flutter_app/utils/app_logger.dart';

typedef AppsflyerPayloadCallback =
    Future<void> Function(Map<String, dynamic> payload);
typedef AppsflyerIdCallback = Future<void> Function(String id);
typedef AppsflyerSdkFactory = AppsflyerSdk Function(AppsFlyerOptions options);

AppsflyerSdk? _appsflyerSdk;
bool _isInitialized = false;
bool _isStopped = false;
AppsflyerSdkFactory _createAppsflyerSdk = (options) => AppsflyerSdk(options);
bool Function() _isSupportedPlatform = () =>
    Platform.isAndroid || Platform.isIOS;
bool Function() _isIOSPlatform = () => Platform.isIOS;
String Function() _appsFlyerDevKey = () => APIKeys.appsFlyerDevKey;
String Function() _appsFlyerAppleAppId = () => APIKeys.appsFlyerAppleAppId;

@visibleForTesting
void setAppsflyerTestOverrides({
  AppsflyerSdkFactory? sdkFactory,
  bool Function()? isSupportedPlatform,
  bool Function()? isIOSPlatform,
  String Function()? appsFlyerDevKey,
  String Function()? appsFlyerAppleAppId,
}) {
  if (sdkFactory != null) {
    _createAppsflyerSdk = sdkFactory;
  }
  if (isSupportedPlatform != null) {
    _isSupportedPlatform = isSupportedPlatform;
  }
  if (isIOSPlatform != null) {
    _isIOSPlatform = isIOSPlatform;
  }
  if (appsFlyerDevKey != null) {
    _appsFlyerDevKey = appsFlyerDevKey;
  }
  if (appsFlyerAppleAppId != null) {
    _appsFlyerAppleAppId = appsFlyerAppleAppId;
  }
}

@visibleForTesting
void resetAppsflyerForTests() {
  _appsflyerSdk = null;
  _isInitialized = false;
  _isStopped = false;
  _createAppsflyerSdk = (options) => AppsflyerSdk(options);
  _isSupportedPlatform = () => Platform.isAndroid || Platform.isIOS;
  _isIOSPlatform = () => Platform.isIOS;
  _appsFlyerDevKey = () => APIKeys.appsFlyerDevKey;
  _appsFlyerAppleAppId = () => APIKeys.appsFlyerAppleAppId;
}

Map<String, dynamic>? _toMap(dynamic value) {
  if (value is Map<String, dynamic>) {
    return value;
  }

  if (value is Map) {
    return value.map((key, entryValue) => MapEntry(key.toString(), entryValue));
  }

  return null;
}

bool get isAppsflyerConfigured =>
    _isSupportedPlatform() &&
    _appsFlyerDevKey().trim().isNotEmpty &&
    (!_isIOSPlatform() || _appsFlyerAppleAppId().trim().isNotEmpty);

/// Starts the SDK, or lets it continue after [stopAppsflyer].
Future<void> initializeAppsflyer({
  required AppsflyerPayloadCallback onConversionData,
  required AppsflyerPayloadCallback onDeepLinkData,
  required AppsflyerIdCallback onAppsflyerId,
}) async {
  if (_isInitialized && !_isStopped) return;
  if (!isAppsflyerConfigured) return;

  try {
    if (_isInitialized) {
      _appsflyerSdk!.stop(false);
      _isStopped = false;
      await _readAppsflyerId(onAppsflyerId);
      return;
    }

    final options = AppsFlyerOptions(
      afDevKey: _appsFlyerDevKey().trim(),
      appId: _isIOSPlatform() ? _appsFlyerAppleAppId().trim() : '',
      showDebug: kDebugMode,
    );
    _appsflyerSdk = _createAppsflyerSdk(options);

    _appsflyerSdk!.onInstallConversionData((dynamic data) {
      final payload = _toMap(data);
      if (payload != null) {
        unawaited(onConversionData(payload));
      }
    });

    _appsflyerSdk!.onDeepLinking((DeepLinkResult result) {
      final payload = <String, dynamic>{
        'status': result.status.name,
        if (result.error != null) 'error': result.error.toString(),
        if (result.deepLink?.clickEvent != null)
          'payload': result.deepLink!.clickEvent,
      };

      if (payload.isNotEmpty) {
        unawaited(onDeepLinkData(payload));
      }
    });

    // The SDK remembers a stop from an earlier run.
    _appsflyerSdk!.stop(false);
    _isStopped = false;
    await _appsflyerSdk!.initSdk(
      registerConversionDataCallback: true,
      registerOnDeepLinkingCallback: true,
    );

    await _readAppsflyerId(onAppsflyerId);
    _isInitialized = true;
  } catch (e) {
    AppLogger.logError('AppsflyerBridge.initializeAppsflyer', e);
  }
}

Future<void> _readAppsflyerId(AppsflyerIdCallback onAppsflyerId) async {
  final id = (await _appsflyerSdk!.getAppsFlyerUID())?.trim() ?? '';
  if (id.isNotEmpty) await onAppsflyerId(id);
}

void stopAppsflyer() {
  if (_isStopped || _appsflyerSdk == null) return;
  _appsflyerSdk!.stop(true);
  _isStopped = true;
}

Future<void> logAppsflyerEvent(
  String eventName,
  Map<String, Object?> properties,
) async {
  if (_appsflyerSdk == null || _isStopped) {
    return;
  }

  try {
    await _appsflyerSdk!.logEvent(
      eventName,
      properties.map((key, value) => MapEntry(key, value?.toString())),
    );
  } catch (e) {
    AppLogger.logError('AppsflyerBridge.logAppsflyerEvent', e);
  }
}
