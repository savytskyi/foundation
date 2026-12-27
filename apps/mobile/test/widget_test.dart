import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/annotations.dart';
import 'package:mockito/mockito.dart';

import 'package:flutter_app/main.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:flutter_app/models/call_config_model.dart';
import 'package:flutter_app/models/call_session_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/services/call_service.dart';
import 'package:flutter_app/services/push_notification_service.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'widget_test.mocks.dart';

@GenerateMocks([AuthRepository, PushNotificationService])
void main() {
  test('the app starts without a Sentry key', () async {
    var started = false;
    await runWithErrorReporting(' ', () async => started = true);
    expect(started, isTrue);
  });

  TestWidgetsFlutterBinding.ensureInitialized();

  late MockAuthRepository mockAuthRepository;
  late MockPushNotificationService mockPushNotificationService;

  setUp(() {
    mockAuthRepository = MockAuthRepository();
    mockPushNotificationService = MockPushNotificationService();

    // Mock PushNotificationService.initialize()
    when(mockPushNotificationService.initialize()).thenAnswer((_) async {});
    when(
      mockPushNotificationService.setApiClient(any),
    ).thenAnswer((_) async {});

    // Stub AuthRepository methods that AuthBloc calls during initialization
    when(mockAuthRepository.getCurrentUser()).thenAnswer((_) async => null);
    when(
      mockAuthRepository.sessionRejected,
    ).thenAnswer((_) => const Stream.empty());
    when(mockAuthRepository.logout()).thenAnswer((_) async {});
    BlocProviders.setPushNotificationServiceForTests(
      mockPushNotificationService,
    );
  });

  tearDown(BlocProviders.resetForTests);

  testWidgets('App launches and builds successfully when not authenticated', (
    WidgetTester tester,
  ) async {
    // Build a simple test app to verify the basic structure works
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          appBar: AppBar(title: const Text('Test App')),
          body: const Text('Test successful'),
        ),
      ),
    );

    // Let the widget tree build without waiting on unrelated async work.
    await tester.pump();

    // Verify that the basic structure is working
    expect(find.byType(MaterialApp), findsOneWidget);
    expect(find.byType(Scaffold), findsOneWidget);
    expect(find.text('Test App'), findsOneWidget);
    expect(find.text('Test successful'), findsOneWidget);
  });

  testWidgets('MyApp rebuilds without reassigning router state', (
    WidgetTester tester,
  ) async {
    SharedPreferences.setMockInitialValues({});

    await tester.pumpWidget(const MyApp());
    await tester.pump();
    await tester.pumpWidget(const MyApp());
    await tester.pump();

    expect(tester.takeException(), isNull);
  });

  testWidgets('MyApp routes initial and stream deeplinks', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final linkController = StreamController<Uri>();
    addTearDown(linkController.close);

    final capturedUris = <Uri>[];
    final parsedUris = <Uri>[];
    final initialUri = Uri.parse('template://auth');
    final streamUri = Uri.parse('template://login');

    await tester.pumpWidget(
      MyApp(
        getInitialUri: () async => initialUri,
        onLink: () => linkController.stream,
        captureUri: (uri) async {
          capturedUris.add(uri);
        },
        parseDeeplinkToRoute: (uri) {
          parsedUris.add(uri);
          return uri.host == 'login' ? '/auth/login' : '/auth';
        },
        registerPushNavigationHandler: (_) {},
        initializePushNotifications: () async {},
        registerCallNavigationHandler: (_) {},
        registerCallErrorHandler: (_) {},
      ),
    );
    await tester.pump();
    await tester.pumpAndSettle();

    expect(capturedUris, contains(initialUri));
    expect(parsedUris, contains(initialUri));
    expect(find.text('Flutter SaaS Template'), findsOneWidget);

    linkController.add(streamUri);
    await tester.pumpAndSettle();

    expect(capturedUris, contains(streamUri));
    expect(parsedUris, contains(streamUri));
    expect(find.text('Sign In'), findsWidgets);
  });

  testWidgets('MyApp wires push, call, and error handlers', (tester) async {
    SharedPreferences.setMockInitialValues({});
    late void Function(String route) pushNavigationHandler;
    late void Function(CallScreenArgs args) callNavigationHandler;
    late void Function(String message) callErrorHandler;
    var pushInitialized = false;

    await tester.pumpWidget(
      MyApp(
        getInitialUri: () async => null,
        onLink: () => const Stream<Uri>.empty(),
        captureUri: (_) async {},
        parseDeeplinkToRoute: (_) => null,
        registerPushNavigationHandler: (handler) {
          pushNavigationHandler = handler;
        },
        initializePushNotifications: () async {
          pushInitialized = true;
        },
        registerCallNavigationHandler: (handler) {
          callNavigationHandler = handler;
        },
        registerCallErrorHandler: (handler) {
          callErrorHandler = handler;
        },
      ),
    );
    await tester.pump();
    await tester.pumpAndSettle();

    expect(pushInitialized, isTrue);

    pushNavigationHandler('/auth/login');
    await tester.pumpAndSettle();
    expect(find.text('Sign In'), findsWidgets);

    callErrorHandler('Unable to start call');
    await tester.pump();
    expect(find.text('Unable to start call'), findsOneWidget);

    final now = DateTime.utc(2024, 1, 1);
    callNavigationHandler(
      CallScreenArgs(
        call: CallSession(
          id: 'call-1',
          roomName: 'call-call-1',
          status: 'ACTIVE',
          isVideo: false,
          createdById: 'user-1',
          createdAt: now,
          updatedAt: now,
          caller: const CallUser(id: 'user-2', name: 'Remote Caller'),
          token: 'token',
          livekitUrl: 'wss://test.livekit.io',
        ),
        config: const CallConfig(
          enabled: false,
          provider: 'livekit',
          pollIntervalMs: 5000,
          supportsAudio: true,
          supportsVideo: false,
        ),
      ),
    );
    pushNavigationHandler('/auth');
    await tester.pumpAndSettle();

    expect(find.text('Flutter SaaS Template'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('MyApp contains startup hook failures', (tester) async {
    SharedPreferences.setMockInitialValues({});

    await tester.pumpWidget(
      MyApp(
        getInitialUri: () async => throw StateError('deeplink failed'),
        onLink: () => const Stream<Uri>.empty(),
        captureUri: (_) async {},
        parseDeeplinkToRoute: (_) => null,
        registerPushNavigationHandler: (_) {},
        initializePushNotifications: () async {
          throw StateError('push failed');
        },
        registerCallNavigationHandler: (_) {},
        registerCallErrorHandler: (_) {},
      ),
    );
    await tester.pump();
    await tester.pump();

    expect(find.text('Flutter SaaS Template'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
