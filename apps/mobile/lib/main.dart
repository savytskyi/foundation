// lib/main.dart
import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart' show defaultTargetPlatform, kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:flutter_app/config/app_constants.dart';
import 'package:flutter_app/config/app_router.dart';
import 'package:flutter_app/config/privacy_tools.dart';
import 'package:flutter_app/config/theme.dart' show AppTheme;
import 'package:flutter_app/firebase_options.dart';
import 'package:flutter_app/services/attribution_service.dart';
import 'package:flutter_app/services/call_service.dart';
import 'package:flutter_app/services/consent_service.dart';
import 'package:flutter_app/services/deeplink_parser.dart';
import 'package:flutter_app/services/push_notification_service.dart';
import 'package:flutter_app/utils/app_logger.dart' show AppLogger;
import 'package:flutter_app/utils/desktop_ui.dart';
import 'package:flutter_app/utils/sentry_options.dart';
import 'package:flutter_app/widgets/auth/auth_subscription_reset_listener.dart';
import 'package:flutter_facebook_auth/flutter_facebook_auth.dart'
    show FacebookAuth;
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:sentry_flutter/sentry_flutter.dart';

typedef InitialUriLoader = Future<Uri?> Function();
typedef LinkStreamProvider = Stream<Uri> Function();
typedef UriCapture = Future<void> Function(Uri uri);
typedef DeeplinkRouteParser = String? Function(Uri uri);
typedef PushNavigationRegistrar =
    void Function(void Function(String route) handler);
typedef PushInitializer = Future<void> Function();
typedef CallNavigationRegistrar =
    void Function(void Function(CallScreenArgs args) handler);
typedef CallErrorRegistrar =
    void Function(void Function(String message) handler);

// Native SDK bootstrap is exercised by platform integration smoke tests. The
// testable app wiring below is covered through MyApp's injectable hooks.
// coverage:ignore-start
Future<void> main() async {
  BlocProviders.apiBaseUrl; // Fails here if the build is misconfigured.
  await runWithErrorReporting(APIKeys.sentryDsn, _startApp);
}

Future<void> _startApp() async {
  WidgetsFlutterBinding.ensureInitialized();

  // Initialize Firebase only if NOT in test mode
  const isFlutterTest = bool.fromEnvironment('FLUTTER_TEST');
  if (!isFlutterTest) {
    await _initializeFirebase();
  }

  if (APIKeys.facebookAppId.isNotEmpty &&
      (kIsWeb || defaultTargetPlatform == TargetPlatform.macOS)) {
    await FacebookAuth.i.webAndDesktopInitialize(
      appId: APIKeys.facebookAppId,
      cookie: true,
      xfbml: true,
      version: AppConstants.facebookGraphApiVersion,
    );
  }

  unawaited(prepareDesktopUI());
  // Analytics must never keep the app from starting.
  try {
    configurePrivacyTools();
    await ConsentService().initialize();
  } catch (e, stackTrace) {
    AppLogger.logError('main.analytics', e, stackTrace);
  }

  runApp(const MyApp());

  resizeDesktopWindow();
}

/// Firebase is optional. Without it there are no push notifications.
Future<void> _initializeFirebase() async {
  final options = FirebaseConfig.currentPlatform;
  if (options == null) {
    AppLogger.logDebug('main', message: 'Firebase is not configured');
    return;
  }
  try {
    if (Firebase.apps.isEmpty) {
      await Firebase.initializeApp(options: options);
      FirebaseMessaging.onBackgroundMessage(firebaseMessagingBackgroundHandler);
    }
  } catch (e, stackTrace) {
    AppLogger.logError('main._initializeFirebase', e, stackTrace);
  }
}
// coverage:ignore-end

/// Runs [startApp], with Sentry if there is a [dsn]. Sentry throws without one,
/// which would leave the user with an empty screen.
@visibleForTesting
Future<void> runWithErrorReporting(
  String dsn,
  Future<void> Function() startApp,
) async {
  if (dsn.trim().isEmpty) return startApp();
  await SentryFlutter.init(
    (options) => configureSentry(options, dsn),
    appRunner: startApp,
  );
}

class MyApp extends StatefulWidget {
  final InitialUriLoader? getInitialUri;
  final LinkStreamProvider? onLink;
  final UriCapture? captureUri;
  final DeeplinkRouteParser? parseDeeplinkToRoute;
  final PushNotificationService? pushNotificationService;
  final PushNavigationRegistrar? registerPushNavigationHandler;
  final PushInitializer? initializePushNotifications;
  final CallNavigationRegistrar? registerCallNavigationHandler;
  final CallErrorRegistrar? registerCallErrorHandler;

  const MyApp({
    super.key,
    this.getInitialUri,
    this.onLink,
    this.captureUri,
    this.parseDeeplinkToRoute,
    this.pushNotificationService,
    this.registerPushNavigationHandler,
    this.initializePushNotifications,
    this.registerCallNavigationHandler,
    this.registerCallErrorHandler,
  });

  @override
  State<MyApp> createState() => _MyAppState();
}

class _MyAppState extends State<MyApp> {
  final GlobalKey<ScaffoldMessengerState> _scaffoldMessengerKey =
      GlobalKey<ScaffoldMessengerState>();
  AppRouter? _appRouter;
  StreamSubscription<Uri>? _linkSubscription;

  @override
  void initState() {
    super.initState();

    // Initialize deeplink parser and push notifications after the router is created
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _initializeDeeplinkParser();
      _initializePushNotifications();
    });
  }

  @override
  void dispose() {
    _linkSubscription?.cancel();
    _appRouter?.dispose();
    super.dispose();
  }

  Future<void> _initializeDeeplinkParser() async {
    try {
      final needsParser =
          widget.getInitialUri == null ||
          widget.onLink == null ||
          widget.parseDeeplinkToRoute == null;
      final deeplinkParser = needsParser ? DeeplinkParser() : null;
      final getInitialUri =
          widget.getInitialUri ?? deeplinkParser!.getInitialUri;
      final onLink = widget.onLink ?? deeplinkParser!.onLink;
      final parseDeeplinkToRoute =
          widget.parseDeeplinkToRoute ?? deeplinkParser!.parseDeeplinkToRoute;
      final captureUri = widget.captureUri ?? AttributionService().captureUri;

      final initialUri = await getInitialUri();
      if (initialUri != null) {
        await captureUri(initialUri);
        final route = parseDeeplinkToRoute(initialUri);
        if (route != null) {
          _appRouter?.router.go(route);
        }
      }

      if (!mounted) return;
      _linkSubscription = onLink().listen((uri) {
        unawaited(captureUri(uri));
        final route = parseDeeplinkToRoute(uri);
        if (route != null) {
          _appRouter?.router.go(route);
        }
      });
    } catch (e) {
      AppLogger.logError('main._initializeDeeplinkParser', e);
    }
  }

  Future<void> _initializePushNotifications() async {
    try {
      final pushService =
          widget.pushNotificationService ??
          BlocProviders.pushNotificationService;
      final registerPushNavigationHandler =
          widget.registerPushNavigationHandler ??
          pushService.setNavigationHandler;
      final initializePushNotifications =
          widget.initializePushNotifications ?? pushService.initialize;
      final registerCallNavigationHandler =
          widget.registerCallNavigationHandler ??
          CallService.instance.setNavigationHandler;
      final registerCallErrorHandler =
          widget.registerCallErrorHandler ??
          CallService.instance.setErrorHandler;

      registerPushNavigationHandler((route) {
        final target = DeeplinkParser().parseRoute(route);
        if (target != null) _appRouter?.router.go(target);
      });

      registerCallNavigationHandler((args) {
        _appRouter?.router.go('/call', extra: args);
      });

      registerCallErrorHandler((message) {
        final messenger = _scaffoldMessengerKey.currentState;
        if (messenger == null) return;
        messenger.hideCurrentSnackBar();
        messenger.showSnackBar(SnackBar(content: Text(message)));
      });

      // Initialize push notifications
      await initializePushNotifications();

      AppLogger.logSuccess('📱 Push notifications initialized');
    } catch (e) {
      AppLogger.logError('main._initializePushNotifications', e);
    }
  }

  @override
  Widget build(BuildContext context) {
    return MultiBlocProvider(
      providers: BlocProviders.providers,
      child: AuthSubscriptionResetListener(
        child: Builder(
          builder: (context) {
            _appRouter ??= AppRouter(context);
            return MaterialApp.router(
              title: AppConstants.appName,
              theme: AppTheme.lightTheme,
              darkTheme: AppTheme.darkTheme,
              themeMode: ThemeMode.system,
              scaffoldMessengerKey: _scaffoldMessengerKey,
              routerConfig: _appRouter!.router,
              debugShowCheckedModeBanner: false,
            );
          },
        ),
      ),
    );
  }
}
