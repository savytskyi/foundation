import 'package:flutter/foundation.dart'
    show TargetPlatform, defaultTargetPlatform, kIsWeb, visibleForTesting;
import 'package:flutter_app/config/app_config.dart';
import 'package:flutter_app/config/app_constants.dart';

class PlatformHelper {
  static bool get isWeb => kIsWeb;
  static bool get isIOS =>
      !isWeb && defaultTargetPlatform == TargetPlatform.iOS;
  static bool get isAndroid =>
      !isWeb && defaultTargetPlatform == TargetPlatform.android;
  static bool get isMacOS =>
      !isWeb && defaultTargetPlatform == TargetPlatform.macOS;
  static bool get isWindows =>
      !isWeb && defaultTargetPlatform == TargetPlatform.windows;
  static bool get isLinux =>
      !isWeb && defaultTargetPlatform == TargetPlatform.linux;
  static bool get isFuchsia =>
      !isWeb && defaultTargetPlatform == TargetPlatform.fuchsia;
  static bool get isDesktopOS => !isWeb && (isMacOS || isWindows || isLinux);

  // Sign-in methods this platform supports and this build is configured for.
  /// Lets tests show the social buttons without real client ids.
  @visibleForTesting
  static bool debugAssumeSocialLoginConfigured = false;

  static bool _isConfigured(String value) =>
      debugAssumeSocialLoginConfigured || value.isNotEmpty;

  static bool get canUseAppleSignIn =>
      isIOS ||
      isMacOS ||
      ((isWeb || isAndroid) &&
          _isConfigured(APIKeys.appleSIWAServiceId) &&
          _isConfigured(APIKeys.appleSIWARedirectURI));
  static bool get canUseGoogleSignIn =>
      (isIOS || isAndroid || isMacOS || isWeb) &&
      _isConfigured(APIKeys.googleWebClientId);
  static bool get canUseFacebookLogin =>
      (isIOS || isAndroid || isMacOS || isWeb) &&
      _isConfigured(APIKeys.facebookAppId);

  /// Needs a WebView for the human verification page.
  static bool get canUsePhoneLogin =>
      (isIOS || isAndroid || isMacOS) && AppConfig.phoneLoginEnabled;
  static bool get supportsIAP => isIOS || isAndroid || isMacOS;
  static bool get isApple => isIOS || isMacOS;
  static bool get isMobile => !kIsWeb && (isIOS || isAndroid);
  static bool get isNativeDesktop =>
      !kIsWeb && (isMacOS || isWindows || isLinux);

  static String get platform {
    if (kIsWeb) return "web";
    if (isAndroid) return "android";
    if (isIOS) return "ios";
    if (isWindows) return "win";
    if (isMacOS) return "osx";
    if (isLinux) return "linux";
    return "ios";
  }
}
