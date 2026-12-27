import 'package:flutter/foundation.dart'
    show TargetPlatform, debugDefaultTargetPlatformOverride;
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/config/app_constants.dart';
import 'package:flutter_app/utils/desktop_ui.dart';
import 'package:flutter_acrylic/window_effect.dart';

class DesktopUiTracker {
  int showCalls = 0;
  int readyCalls = 0;
  int initializeCalls = 0;
  int hideCalls = 0;
  int macosCalls = 0;
  final List<WindowEffect> effects = [];
  Size? minSize;
  Size? size;
  Alignment? alignment;
  String? title;
}

DesktopUiBindings buildBindings({
  required DesktopUiPlatform platform,
  required DesktopUiTracker tracker,
}) {
  return DesktopUiBindings(
    platform: platform,
    showWindow: () {
      tracker.showCalls += 1;
    },
    onWindowReady: (callback) {
      tracker.readyCalls += 1;
      callback();
    },
    setWindowProperties:
        ({
          required Size minSize,
          required Size size,
          required Alignment alignment,
          required String title,
        }) {
          tracker.minSize = minSize;
          tracker.size = size;
          tracker.alignment = alignment;
          tracker.title = title;
        },
    setWindowEffect: ({required WindowEffect effect}) async {
      tracker.effects.add(effect);
    },
    initializeWindow: () async {
      tracker.initializeCalls += 1;
    },
    hideWindowControls: () async {
      tracker.hideCalls += 1;
    },
    configureMacosWindowUtils: () async {
      tracker.macosCalls += 1;
    },
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  tearDown(() {
    debugDefaultTargetPlatformOverride = null;
  });

  test('default bindings are no-ops on non-desktop platforms', () async {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    final bindings = DesktopUiBindings.defaults();
    var readyCallbackCalled = false;

    bindings.showWindow();
    bindings.onWindowReady(() {
      readyCallbackCalled = true;
    });
    bindings.setWindowProperties(
      minSize: const Size(1, 1),
      size: const Size(2, 2),
      alignment: Alignment.center,
      title: 'Ignored',
    );
    await bindings.setWindowEffect(effect: WindowEffect.aero);
    await bindings.initializeWindow();
    await bindings.hideWindowControls();
    await bindings.configureMacosWindowUtils();

    expect(bindings.platform.isDesktopOS, isFalse);
    expect(readyCallbackCalled, isFalse);
  });

  test('DesktopUiPlatform.current follows target platform overrides', () {
    debugDefaultTargetPlatformOverride = TargetPlatform.windows;
    expect(DesktopUiPlatform.current().isWindows, isTrue);

    debugDefaultTargetPlatformOverride = TargetPlatform.linux;
    expect(DesktopUiPlatform.current().isLinux, isTrue);

    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    expect(DesktopUiPlatform.current().isDesktopOS, isFalse);
  });

  test(
    'top-level defaults skip native work on non-desktop platforms',
    () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;

      resizeDesktopWindow();
      await setWindowEffect();
      await configureMacosWindowUtils();
      await prepareDesktopUI();
    },
  );

  test('resizeDesktopWindow skips non-desktop platforms', () {
    final tracker = DesktopUiTracker();
    final bindings = buildBindings(
      platform: const DesktopUiPlatform(
        isDesktopOS: false,
        isMacOS: false,
        isWindows: false,
        isLinux: false,
      ),
      tracker: tracker,
    );

    resizeDesktopWindow(bindings: bindings);

    expect(tracker.showCalls, 0);
    expect(tracker.readyCalls, 0);
  });

  test('resizeDesktopWindow configures window on desktop', () {
    final tracker = DesktopUiTracker();
    final bindings = buildBindings(
      platform: const DesktopUiPlatform(
        isDesktopOS: true,
        isMacOS: false,
        isWindows: true,
        isLinux: false,
      ),
      tracker: tracker,
    );

    resizeDesktopWindow(bindings: bindings);

    expect(tracker.showCalls, 2);
    expect(tracker.readyCalls, 1);
    expect(tracker.minSize, const Size(400, 700));
    expect(tracker.size, const Size(1200, 700));
    expect(tracker.alignment, Alignment.center);
    expect(tracker.title, AppConstants.appName);
  });

  test('setWindowEffect applies effect on mac or windows', () async {
    final tracker = DesktopUiTracker();
    final bindings = buildBindings(
      platform: const DesktopUiPlatform(
        isDesktopOS: true,
        isMacOS: true,
        isWindows: false,
        isLinux: false,
      ),
      tracker: tracker,
    );

    await setWindowEffect(bindings: bindings);

    expect(tracker.effects, [WindowEffect.aero]);
    expect(tracker.showCalls, 2);
  });

  test('setWindowEffect skips effect on non-mac/windows', () async {
    final tracker = DesktopUiTracker();
    final bindings = buildBindings(
      platform: const DesktopUiPlatform(
        isDesktopOS: true,
        isMacOS: false,
        isWindows: false,
        isLinux: true,
      ),
      tracker: tracker,
    );

    await setWindowEffect(bindings: bindings);

    expect(tracker.effects, isEmpty);
    expect(tracker.showCalls, 2);
  });

  test('configureMacosWindowUtils delegates to bindings', () async {
    final tracker = DesktopUiTracker();
    final bindings = buildBindings(
      platform: const DesktopUiPlatform(
        isDesktopOS: true,
        isMacOS: true,
        isWindows: false,
        isLinux: false,
      ),
      tracker: tracker,
    );

    await configureMacosWindowUtils(bindings: bindings);

    expect(tracker.macosCalls, 1);
  });

  test('prepareDesktopUI configures macos only', () async {
    final tracker = DesktopUiTracker();
    final bindings = buildBindings(
      platform: const DesktopUiPlatform(
        isDesktopOS: true,
        isMacOS: true,
        isWindows: false,
        isLinux: false,
      ),
      tracker: tracker,
    );

    await prepareDesktopUI(bindings: bindings);

    expect(tracker.macosCalls, 1);
    expect(tracker.initializeCalls, 0);
    expect(tracker.hideCalls, 0);
  });

  test('prepareDesktopUI configures windows init and hides controls', () async {
    final tracker = DesktopUiTracker();
    final bindings = buildBindings(
      platform: const DesktopUiPlatform(
        isDesktopOS: true,
        isMacOS: false,
        isWindows: true,
        isLinux: false,
      ),
      tracker: tracker,
    );

    await prepareDesktopUI(bindings: bindings);

    expect(tracker.macosCalls, 0);
    expect(tracker.initializeCalls, 1);
    expect(tracker.hideCalls, 1);
  });

  test(
    'prepareDesktopUI configures linux init without hiding controls',
    () async {
      final tracker = DesktopUiTracker();
      final bindings = buildBindings(
        platform: const DesktopUiPlatform(
          isDesktopOS: true,
          isMacOS: false,
          isWindows: false,
          isLinux: true,
        ),
        tracker: tracker,
      );

      await prepareDesktopUI(bindings: bindings);

      expect(tracker.macosCalls, 0);
      expect(tracker.initializeCalls, 1);
      expect(tracker.hideCalls, 0);
    },
  );
}
