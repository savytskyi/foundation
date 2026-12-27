import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/utils/platform_helpers.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  tearDown(() {
    PlatformHelper.debugAssumeSocialLoginConfigured = false;
    debugDefaultTargetPlatformOverride = null;
  });

  test('detects iOS platform', () {
    debugDefaultTargetPlatformOverride = TargetPlatform.iOS;

    expect(PlatformHelper.isIOS, isTrue);
    expect(PlatformHelper.isAndroid, isFalse);
    expect(PlatformHelper.platform, 'ios');
  });

  test('detects Android platform', () {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;

    expect(PlatformHelper.isAndroid, isTrue);
    expect(PlatformHelper.isIOS, isFalse);
    expect(PlatformHelper.platform, 'android');
  });

  test('detects desktop platforms', () {
    debugDefaultTargetPlatformOverride = TargetPlatform.windows;
    expect(PlatformHelper.isDesktopOS, isTrue);
    expect(PlatformHelper.isNativeDesktop, isTrue);
    expect(PlatformHelper.platform, 'win');

    debugDefaultTargetPlatformOverride = TargetPlatform.macOS;
    expect(PlatformHelper.isDesktopOS, isTrue);
    expect(PlatformHelper.isNativeDesktop, isTrue);
    expect(PlatformHelper.platform, 'osx');

    debugDefaultTargetPlatformOverride = TargetPlatform.linux;
    expect(PlatformHelper.isDesktopOS, isTrue);
    expect(PlatformHelper.isNativeDesktop, isTrue);
    expect(PlatformHelper.platform, 'linux');
  });

  test('detects fuchsia and uses default platform fallback', () {
    debugDefaultTargetPlatformOverride = TargetPlatform.fuchsia;

    expect(PlatformHelper.isFuchsia, isTrue);
    expect(PlatformHelper.platform, 'ios');
  });

  test('offers a social login only when the build has its ids', () {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    expect(PlatformHelper.canUseAppleSignIn, isFalse);
    expect(PlatformHelper.canUseGoogleSignIn, isFalse);
    expect(PlatformHelper.canUseFacebookLogin, isFalse);
  });

  test('enables social auth only on supported native platforms', () {
    PlatformHelper.debugAssumeSocialLoginConfigured = true;
    for (final platform in [
      TargetPlatform.android,
      TargetPlatform.iOS,
      TargetPlatform.macOS,
    ]) {
      debugDefaultTargetPlatformOverride = platform;

      expect(PlatformHelper.canUseAppleSignIn, isTrue);
      expect(PlatformHelper.canUseGoogleSignIn, isTrue);
      expect(PlatformHelper.canUseFacebookLogin, isTrue);
    }

    for (final platform in [
      TargetPlatform.windows,
      TargetPlatform.linux,
      TargetPlatform.fuchsia,
    ]) {
      debugDefaultTargetPlatformOverride = platform;

      expect(PlatformHelper.canUseAppleSignIn, isFalse);
      expect(PlatformHelper.canUseGoogleSignIn, isFalse);
      expect(PlatformHelper.canUseFacebookLogin, isFalse);
    }
  });
}
