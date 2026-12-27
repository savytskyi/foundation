import 'package:flutter/foundation.dart';
import 'package:flutter_app/firebase_options.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  tearDown(() => debugDefaultTargetPlatformOverride = null);

  test('a build without Firebase settings has no Firebase', () {
    for (final platform in TargetPlatform.values) {
      debugDefaultTargetPlatformOverride = platform;
      expect(FirebaseConfig.currentPlatform, isNull);
    }
  });
}
