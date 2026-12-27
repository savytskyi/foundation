// lib/services/iap/iap_core.dart
import 'package:flutter/foundation.dart' show visibleForTesting;
import 'package:flutter_app/services/iap/apple_storekit2_client.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:in_app_purchase/in_app_purchase.dart';

class IAPCore {
  static final IAPCore _instance = IAPCore._internal();
  factory IAPCore() => _instance;
  IAPCore._internal();

  InAppPurchase get _inAppPurchase => InAppPurchase.instance;
  bool _isInitialized = false;

  bool get isInitialized => _isInitialized;

  bool isAvailable =
      PlatformHelper.isAndroid ||
      PlatformHelper.isIOS ||
      PlatformHelper.isMacOS;

  InAppPurchase get inAppPurchase => _inAppPurchase;

  @visibleForTesting
  void resetForTests() {
    _isInitialized = false;
    isAvailable =
        PlatformHelper.isAndroid ||
        PlatformHelper.isIOS ||
        PlatformHelper.isMacOS;
  }

  Future<bool> initialize() async {
    if (!PlatformHelper.supportsIAP) {
      isAvailable = false;
      return false;
    }
    if (_isInitialized) return isAvailable;

    if (PlatformHelper.isIOS || PlatformHelper.isMacOS) {
      final storeKit2Enabled = await AppleStoreKit2Client.instance
          .enableStoreKit2();
      if (!storeKit2Enabled) {
        AppLogger.logDebug(
          'IAPCore.initialize',
          message: 'StoreKit 2 is required but could not be enabled',
        );
        isAvailable = false;
        _isInitialized = false;
        return false;
      }
    }

    final runtimeAvailability = await _inAppPurchase.isAvailable();
    isAvailable = runtimeAvailability;
    if (!runtimeAvailability) {
      _isInitialized = false;
      return false;
    }

    _isInitialized = true;
    AppLogger.logDebug('IAPCore initialized successfully');
    return true;
  }
}
