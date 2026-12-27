import 'package:firebase_core/firebase_core.dart' show FirebaseOptions;
import 'package:flutter/foundation.dart';

/// Firebase settings from the build configuration. Firebase is optional:
/// without them the app runs without push notifications and Firebase Analytics.
class FirebaseConfig {
  static const _projectId = String.fromEnvironment('FIREBASE_PROJECT_ID');
  static const _senderId = String.fromEnvironment(
    'FIREBASE_MESSAGING_SENDER_ID',
  );
  static const _storageBucket = String.fromEnvironment(
    'FIREBASE_STORAGE_BUCKET',
  );

  /// Options for this platform, or null when Firebase is not configured for it.
  static FirebaseOptions? get currentPlatform {
    if (kIsWeb) {
      return build(
        apiKey: const String.fromEnvironment('FIREBASE_WEB_API_KEY'),
        appId: const String.fromEnvironment('FIREBASE_WEB_APP_ID'),
        authDomain: const String.fromEnvironment('FIREBASE_WEB_AUTH_DOMAIN'),
        measurementId: const String.fromEnvironment(
          'FIREBASE_WEB_MEASUREMENT_ID',
        ),
      );
    }
    return switch (defaultTargetPlatform) {
      TargetPlatform.android => build(
        apiKey: const String.fromEnvironment('FIREBASE_ANDROID_API_KEY'),
        appId: const String.fromEnvironment('FIREBASE_ANDROID_APP_ID'),
      ),
      TargetPlatform.iOS || TargetPlatform.macOS => build(
        apiKey: const String.fromEnvironment('FIREBASE_APPLE_API_KEY'),
        appId: const String.fromEnvironment('FIREBASE_APPLE_APP_ID'),
        iosBundleId: const String.fromEnvironment('FIREBASE_APPLE_BUNDLE_ID'),
      ),
      // firebase_messaging does not support Windows and Linux.
      _ => null,
    };
  }

  @visibleForTesting
  static FirebaseOptions? build({
    required String apiKey,
    required String appId,
    String projectId = _projectId,
    String senderId = _senderId,
    String authDomain = '',
    String measurementId = '',
    String iosBundleId = '',
  }) {
    if ([apiKey, appId, projectId, senderId].any((value) => value.isEmpty)) {
      return null;
    }
    return FirebaseOptions(
      apiKey: apiKey,
      appId: appId,
      projectId: projectId,
      messagingSenderId: senderId,
      storageBucket: _storageBucket.isEmpty ? null : _storageBucket,
      authDomain: authDomain.isEmpty ? null : authDomain,
      measurementId: measurementId.isEmpty ? null : measurementId,
      iosBundleId: iosBundleId.isEmpty ? null : iosBundleId,
    );
  }
}
