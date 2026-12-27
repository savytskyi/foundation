import 'package:flutter/foundation.dart';

/// Build-time settings, passed with `--dart-define-from-file=.env`.
/// See `docs/CONFIGURATION.md`.
class AppConfig {
  static const _apiBaseUrl = String.fromEnvironment('API_BASE_URL');

  // A release build without API_BASE_URL does not compile, on any platform:
  // the division by zero is evaluated by the compiler.
  static const _apiBaseUrlIsRequiredInRelease =
      kReleaseMode && _apiBaseUrl == '' ? '${1 ~/ 0}' : _apiBaseUrl;

  static String get apiBaseUrl =>
      resolveApiBaseUrl(_apiBaseUrlIsRequiredInRelease);

  /// Optional features. Turning one off removes its navigation, routes and
  /// background work.
  static const billingEnabled = bool.fromEnvironment(
    'FEATURE_BILLING',
    defaultValue: true,
  );
  static const chatEnabled = bool.fromEnvironment(
    'FEATURE_CHAT',
    defaultValue: true,
  );
  static const callsEnabled = bool.fromEnvironment(
    'FEATURE_CALLS',
    defaultValue: true,
  );
  static const sampleActionsEnabled = bool.fromEnvironment(
    'FEATURE_SAMPLE_ACTIONS',
    defaultValue: true,
  );

  static const phoneLoginEnabled = bool.fromEnvironment(
    'FEATURE_PHONE_LOGIN',
    defaultValue: true,
  );

  /// Links with this scheme, or https links to [appLinkHost], open the app.
  /// Both must match the native settings.
  static const deepLinkScheme = String.fromEnvironment(
    'DEEP_LINK_SCHEME',
    defaultValue: 'template.deeplink',
  );
  static const appLinkHost = String.fromEnvironment('APP_LINK_HOST');
}

/// Checks [value] and returns it without a trailing slash.
///
/// Development builds fall back to a backend on this computer. Release builds
/// must name an https server.
String resolveApiBaseUrl(String value, {bool isRelease = kReleaseMode}) {
  final trimmed = value.trim();
  if (trimmed.isEmpty && !isRelease) {
    // The Android emulator reaches the computer it runs on as 10.0.2.2.
    return !kIsWeb && defaultTargetPlatform == TargetPlatform.android
        ? 'http://10.0.2.2:3000'
        : 'http://localhost:3000';
  }

  final uri = Uri.tryParse(trimmed);
  final isValid =
      uri != null &&
      uri.host.isNotEmpty &&
      (uri.scheme == 'https' || (!isRelease && uri.scheme == 'http')) &&
      uri.userInfo.isEmpty &&
      !uri.hasQuery &&
      !uri.hasFragment;
  if (!isValid) {
    throw StateError(
      'API_BASE_URL must be an ${isRelease ? 'https' : 'http(s)'} URL such as '
      'https://api.example.com, but is "$trimmed".',
    );
  }
  return trimmed.replaceFirst(RegExp(r'/+$'), '');
}
