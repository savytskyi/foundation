import 'package:bitsdojo_window/bitsdojo_window.dart'
    show appWindow, doWhenWindowReady;
import 'package:flutter/material.dart';
import 'package:flutter_acrylic/window.dart' show Window;
import 'package:flutter_acrylic/window_effect.dart';
import 'package:flutter_app/config/app_constants.dart';
import 'package:flutter_app/utils/platform_helpers.dart' show PlatformHelper;
import 'package:macos_ui/macos_ui.dart';

typedef WindowReadyHandler = void Function(VoidCallback callback);
typedef SetWindowProperties =
    void Function({
      required Size minSize,
      required Size size,
      required Alignment alignment,
      required String title,
    });
typedef SetWindowEffect = Future<void> Function({required WindowEffect effect});

class DesktopUiPlatform {
  final bool isDesktopOS;
  final bool isMacOS;
  final bool isWindows;
  final bool isLinux;

  const DesktopUiPlatform({
    required this.isDesktopOS,
    required this.isMacOS,
    required this.isWindows,
    required this.isLinux,
  });

  factory DesktopUiPlatform.current() {
    return DesktopUiPlatform(
      isDesktopOS: PlatformHelper.isDesktopOS,
      isMacOS: PlatformHelper.isMacOS,
      isWindows: PlatformHelper.isWindows,
      isLinux: PlatformHelper.isLinux,
    );
  }
}

class DesktopUiBindings {
  final DesktopUiPlatform platform;
  final VoidCallback showWindow;
  final WindowReadyHandler onWindowReady;
  final SetWindowProperties setWindowProperties;
  final SetWindowEffect setWindowEffect;
  final Future<void> Function() initializeWindow;
  final Future<void> Function() hideWindowControls;
  final Future<void> Function() configureMacosWindowUtils;

  const DesktopUiBindings({
    required this.platform,
    required this.showWindow,
    required this.onWindowReady,
    required this.setWindowProperties,
    required this.setWindowEffect,
    required this.initializeWindow,
    required this.hideWindowControls,
    required this.configureMacosWindowUtils,
  });

  factory DesktopUiBindings.defaults() {
    final platform = DesktopUiPlatform.current();
    if (!platform.isDesktopOS) {
      return DesktopUiBindings(
        platform: platform,
        showWindow: () {},
        onWindowReady: (_) {},
        setWindowProperties:
            ({
              required Size minSize,
              required Size size,
              required Alignment alignment,
              required String title,
            }) {},
        setWindowEffect: ({required WindowEffect effect}) async {},
        initializeWindow: () async {},
        hideWindowControls: () async {},
        configureMacosWindowUtils: () async {},
      );
    }

    // These closures bind directly to desktop host-window plugins. The
    // behavior is covered through injected bindings in unit tests.
    // coverage:ignore-start
    return DesktopUiBindings(
      platform: platform,
      showWindow: appWindow.show,
      onWindowReady: doWhenWindowReady,
      setWindowProperties:
          ({
            required Size minSize,
            required Size size,
            required Alignment alignment,
            required String title,
          }) {
            appWindow.minSize = minSize;
            appWindow.size = size;
            appWindow.alignment = alignment;
            appWindow.title = title;
          },
      setWindowEffect: ({required WindowEffect effect}) {
        return Window.setEffect(effect: effect);
      },
      initializeWindow: Window.initialize,
      hideWindowControls: Window.hideWindowControls,
      configureMacosWindowUtils: () async {
        const config = MacosWindowUtilsConfig(
          toolbarStyle: NSWindowToolbarStyle.unified,
        );
        await config.apply();
      },
    );
    // coverage:ignore-end
  }
}

void resizeDesktopWindow({DesktopUiBindings? bindings}) {
  final deps = bindings ?? DesktopUiBindings.defaults();
  if (!deps.platform.isDesktopOS) {
    return;
  }

  deps.showWindow();
  deps.onWindowReady(() {
    const initialSize = Size(1200, 700);
    deps.setWindowProperties(
      minSize: const Size(400, 700),
      size: initialSize,
      alignment: Alignment.center,
      title: AppConstants.appName,
    );
    deps.showWindow();
  });
}

Future<void> setWindowEffect({DesktopUiBindings? bindings}) async {
  final deps = bindings ?? DesktopUiBindings.defaults();
  if (deps.platform.isMacOS || deps.platform.isWindows) {
    await deps.setWindowEffect(effect: WindowEffect.aero);
  }

  resizeDesktopWindow(bindings: deps);
}

Future<void> configureMacosWindowUtils({DesktopUiBindings? bindings}) async {
  final deps = bindings ?? DesktopUiBindings.defaults();
  await deps.configureMacosWindowUtils();
}

Future<void> prepareDesktopUI({DesktopUiBindings? bindings}) async {
  final deps = bindings ?? DesktopUiBindings.defaults();
  if (deps.platform.isMacOS) {
    await deps.configureMacosWindowUtils();
  }

  if (deps.platform.isWindows || deps.platform.isLinux) {
    await deps.initializeWindow(); // Should never be called for macos!

    if (deps.platform.isWindows) {
      await deps.hideWindowControls();
    }
  }
}
