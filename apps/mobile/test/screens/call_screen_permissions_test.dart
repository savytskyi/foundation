import 'package:flutter/foundation.dart';
import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_app/models/call_config_model.dart';
import 'package:flutter_app/models/call_session_model.dart';
import 'package:flutter_app/repositories/call_repository.dart';
import 'package:flutter_app/screens/call/call_screen.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/call_service.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import 'package:permission_handler_platform_interface/permission_handler_platform_interface.dart';

class _TestPermissionHandler extends PermissionHandlerPlatform {
  _TestPermissionHandler(this._requestResults);

  final List<Map<Permission, PermissionStatus>> _requestResults;
  int requestCount = 0;
  bool openSettingsCalled = false;

  @override
  Future<Map<Permission, PermissionStatus>> requestPermissions(
    List<Permission> permissions,
  ) async {
    final index = requestCount < _requestResults.length
        ? requestCount
        : _requestResults.length - 1;
    requestCount += 1;
    return _requestResults.isNotEmpty
        ? _requestResults[index]
        : <Permission, PermissionStatus>{};
  }

  @override
  Future<bool> openAppSettings() async {
    openSettingsCalled = true;
    return true;
  }
}

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class _FakeCallRepository extends CallRepository {
  _FakeCallRepository({
    this.getCallResult,
    this.getCallError,
    this.endCallResult,
    this.endCallError,
  }) : super(apiClient: ApiClient(baseUrl: 'http://test'));

  final CallSession? getCallResult;
  final Object? getCallError;
  final CallSession? endCallResult;
  final Object? endCallError;
  int getCallCalls = 0;
  int endCallCalls = 0;

  @override
  Future<CallSession> getCall(String callId) async {
    getCallCalls += 1;
    if (getCallError != null) {
      throw getCallError!;
    }
    return getCallResult!;
  }

  @override
  Future<CallSession> endCall(String callId) async {
    endCallCalls += 1;
    if (endCallError != null) {
      throw endCallError!;
    }
    return endCallResult ?? getCallResult!;
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('connects with injected room connector and handles controls', (
    tester,
  ) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.macOS;
    try {
      final authBloc = MockAuthBloc();
      final authState = AuthAuthenticated(
        user: User(id: 'user-1', name: 'User One'),
      );
      whenListen(
        authBloc,
        Stream<AuthState>.value(authState),
        initialState: authState,
      );
      addTearDown(authBloc.close);

      final now = DateTime.utc(2024, 1, 1);
      final call = CallSession(
        id: 'call-1',
        roomName: 'call-call-1',
        status: 'RINGING',
        isVideo: true,
        createdById: 'user-1',
        createdAt: now,
        updatedAt: now,
        caller: const CallUser(id: 'user-2', name: 'Remote Caller'),
        participants: const [
          CallParticipant(
            id: 'participant-2',
            userId: 'user-2',
            status: 'JOINED',
            user: CallUser(id: 'user-2', name: 'Remote Person'),
          ),
        ],
        token: 'token-123',
        livekitUrl: 'wss://test.livekit.io',
      );
      const config = CallConfig(
        enabled: false,
        provider: 'livekit',
        pollIntervalMs: 5000,
        supportsAudio: true,
        supportsVideo: true,
        livekit: LiveKitConfig(url: 'wss://test.livekit.io'),
      );
      final callRepository = _FakeCallRepository(endCallResult: call);
      final connectCalls = <({String url, String token})>[];
      var disconnectCalls = 0;

      final router = GoRouter(
        initialLocation: '/call',
        routes: [
          GoRoute(
            path: '/call',
            builder: (context, state) => CallScreen(
              args: CallScreenArgs(call: call, config: config),
              callRepository: callRepository,
              connectToRoom: (_, url, token) async {
                connectCalls.add((url: url, token: token));
              },
              disconnectRoom: (_) async {
                disconnectCalls += 1;
              },
            ),
          ),
          GoRoute(
            path: '/home',
            builder: (context, state) => const Scaffold(body: Text('Home')),
          ),
        ],
      );

      await tester.pumpWidget(
        BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: MaterialApp.router(routerConfig: router),
        ),
      );
      await tester.pump();
      await tester.pump();

      expect(connectCalls, [
        (url: 'wss://test.livekit.io', token: 'token-123'),
      ]);
      expect(find.text('Remote Person'), findsOneWidget);
      expect(find.text('Ringing...'), findsOneWidget);

      await tester.tap(find.byIcon(Icons.mic));
      await tester.pump();
      expect(find.byIcon(Icons.mic_off), findsOneWidget);

      await tester.tap(find.byIcon(Icons.videocam));
      await tester.pump();
      expect(find.byIcon(Icons.videocam_off), findsOneWidget);

      await tester.tap(find.byIcon(Icons.call_end));
      await tester.pumpAndSettle();

      expect(callRepository.endCallCalls, 1);
      expect(disconnectCalls, 1);
      expect(find.text('Home'), findsOneWidget);
    } finally {
      debugDefaultTargetPlatformOverride = null;
    }
  });

  testWidgets('notifies CallKit when a mobile audio call connects and ends', (
    tester,
  ) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    try {
      final originalHandler = PermissionHandlerPlatform.instance;
      final permissionHandler = _TestPermissionHandler([
        {Permission.microphone: PermissionStatus.granted},
      ]);
      PermissionHandlerPlatform.instance = permissionHandler;
      addTearDown(() {
        PermissionHandlerPlatform.instance = originalHandler;
      });

      const callkitChannel = MethodChannel('flutter_callkit_incoming');
      final callkitCalls = <MethodCall>[];
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(callkitChannel, (call) async {
            callkitCalls.add(call);
            return null;
          });
      addTearDown(() {
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(callkitChannel, null);
      });

      final authBloc = MockAuthBloc();
      final authState = AuthAuthenticated(
        user: User(id: 'user-1', name: 'User One'),
      );
      whenListen(
        authBloc,
        Stream<AuthState>.value(authState),
        initialState: authState,
      );
      addTearDown(authBloc.close);

      final now = DateTime.utc(2024, 1, 1);
      final call = CallSession(
        id: 'call-1',
        roomName: 'call-call-1',
        status: 'ACTIVE',
        isVideo: false,
        createdById: 'user-1',
        createdAt: now,
        updatedAt: now,
        caller: const CallUser(id: 'user-2', name: 'Remote Caller'),
        participants: const [],
        token: 'token-123',
        livekitUrl: 'wss://test.livekit.io',
      );
      const config = CallConfig(
        enabled: false,
        provider: 'livekit',
        pollIntervalMs: 5000,
        supportsAudio: true,
        supportsVideo: false,
        livekit: LiveKitConfig(url: 'wss://test.livekit.io'),
      );
      final callRepository = _FakeCallRepository(endCallResult: call);
      final connectCalls = <({String url, String token})>[];
      var disconnectCalls = 0;

      final router = GoRouter(
        initialLocation: '/call',
        routes: [
          GoRoute(
            path: '/call',
            builder: (context, state) => CallScreen(
              args: CallScreenArgs(call: call, config: config),
              callRepository: callRepository,
              connectToRoom: (_, url, token) async {
                connectCalls.add((url: url, token: token));
              },
              disconnectRoom: (_) async {
                disconnectCalls += 1;
              },
            ),
          ),
          GoRoute(
            path: '/home',
            builder: (context, state) => const Scaffold(body: Text('Home')),
          ),
        ],
      );

      await tester.pumpWidget(
        BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: MaterialApp.router(routerConfig: router),
        ),
      );
      await tester.pump();
      await tester.pump();

      expect(permissionHandler.requestCount, 1);
      expect(connectCalls, [
        (url: 'wss://test.livekit.io', token: 'token-123'),
      ]);
      expect(
        callkitCalls
            .where((call) => call.method == 'callConnected')
            .map((call) => (call.arguments as Map)['id']),
        ['call-1'],
      );

      await tester.tap(find.byIcon(Icons.mic));
      await tester.pump();

      expect(
        callkitCalls
            .where((call) => call.method == 'muteCall')
            .map((call) => call.arguments as Map),
        [
          {'id': 'call-1', 'isMuted': true},
        ],
      );

      await tester.tap(find.byIcon(Icons.call_end));
      await tester.pumpAndSettle();

      expect(callRepository.endCallCalls, 1);
      expect(disconnectCalls, 1);
      expect(
        callkitCalls
            .where((call) => call.method == 'endCall')
            .map((call) => (call.arguments as Map)['id']),
        ['call-1'],
      );
      expect(find.text('Home'), findsOneWidget);
    } finally {
      debugDefaultTargetPlatformOverride = null;
    }
  });

  testWidgets('does not poll the repository when the call is already ended', (
    tester,
  ) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.macOS;
    try {
      final authBloc = MockAuthBloc();
      final authState = AuthAuthenticated(
        user: User(id: 'user-1', name: 'User One'),
      );
      whenListen(
        authBloc,
        Stream<AuthState>.value(authState),
        initialState: authState,
      );
      addTearDown(authBloc.close);

      final now = DateTime.utc(2024, 1, 1);
      final call = CallSession(
        id: 'call-1',
        roomName: 'call-call-1',
        status: 'ENDED',
        isVideo: false,
        createdById: 'user-1',
        createdAt: now,
        updatedAt: now,
        endedAt: now.add(const Duration(minutes: 1)),
        caller: const CallUser(id: 'user-2', name: 'Remote Caller'),
        participants: const [],
        token: 'token-123',
        livekitUrl: 'wss://test.livekit.io',
      );
      const config = CallConfig(
        enabled: true,
        provider: 'livekit',
        pollIntervalMs: 5,
        supportsAudio: true,
        supportsVideo: false,
        livekit: LiveKitConfig(url: 'wss://test.livekit.io'),
      );
      final callRepository = _FakeCallRepository(
        getCallError: StateError('should not poll ended calls'),
      );

      final router = GoRouter(
        initialLocation: '/call',
        routes: [
          GoRoute(
            path: '/call',
            builder: (context, state) => CallScreen(
              args: CallScreenArgs(call: call, config: config),
              callRepository: callRepository,
              connectToRoom: (_, __, ___) async {},
              disconnectRoom: (_) async {},
            ),
          ),
          GoRoute(
            path: '/home',
            builder: (context, state) => const Scaffold(body: Text('Home')),
          ),
        ],
      );

      await tester.pumpWidget(
        BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: MaterialApp.router(routerConfig: router),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 10));

      expect(callRepository.getCallCalls, 0);
      expect(find.text('Remote Caller'), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump();
    } finally {
      debugDefaultTargetPlatformOverride = null;
    }
  });

  testWidgets('shows initials when the photo of the caller cannot be loaded', (
    tester,
  ) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.macOS;
    final originalOnError = FlutterError.onError;
    FlutterError.onError = (details) {
      if (details.exception is NetworkImageLoadException) {
        return;
      }
      originalOnError?.call(details);
    };
    addTearDown(() => FlutterError.onError = originalOnError);

    try {
      final authBloc = MockAuthBloc();
      final authState = AuthAuthenticated(
        user: User(id: 'user-1', name: 'User One'),
      );
      whenListen(
        authBloc,
        Stream<AuthState>.value(authState),
        initialState: authState,
      );
      addTearDown(authBloc.close);

      final now = DateTime.utc(2024, 1, 1);
      final call = CallSession(
        id: 'call-1',
        roomName: 'call-call-1',
        status: 'ACTIVE',
        isVideo: false,
        createdById: 'user-1',
        createdAt: now,
        updatedAt: now,
        caller: const CallUser(
          id: 'user-2',
          name: 'Remote Caller',
          profilePhotoUrl: 'https://example.test/avatar.png',
        ),
        participants: const [],
        token: 'token-123',
        livekitUrl: 'wss://test.livekit.io',
      );
      const config = CallConfig(
        enabled: false,
        provider: 'livekit',
        pollIntervalMs: 5000,
        supportsAudio: true,
        supportsVideo: false,
        livekit: LiveKitConfig(url: 'wss://test.livekit.io'),
      );

      final router = GoRouter(
        initialLocation: '/call',
        routes: [
          GoRoute(
            path: '/call',
            builder: (context, state) => CallScreen(
              args: CallScreenArgs(call: call, config: config),
              callRepository: _FakeCallRepository(endCallResult: call),
              connectToRoom: (_, __, ___) async {},
              disconnectRoom: (_) async {},
            ),
          ),
          GoRoute(
            path: '/home',
            builder: (context, state) => const Scaffold(body: Text('Home')),
          ),
        ],
      );

      await tester.pumpWidget(
        BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: MaterialApp.router(routerConfig: router),
        ),
      );
      await tester.pump();

      final avatar = tester.widget<CircleAvatar>(find.byType(CircleAvatar));
      expect(avatar.backgroundImage, isNull);
      expect(find.text('RC'), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump();
    } finally {
      debugDefaultTargetPlatformOverride = null;
    }
  });

  testWidgets('cleans up and returns home when room connection fails', (
    tester,
  ) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.macOS;
    try {
      final authBloc = MockAuthBloc();
      final authState = AuthAuthenticated(
        user: User(id: 'user-1', name: 'User One'),
      );
      whenListen(
        authBloc,
        Stream<AuthState>.value(authState),
        initialState: authState,
      );
      addTearDown(authBloc.close);

      final now = DateTime.utc(2024, 1, 1);
      final call = CallSession(
        id: 'call-1',
        roomName: 'call-call-1',
        status: 'RINGING',
        isVideo: false,
        createdById: 'user-1',
        createdAt: now,
        updatedAt: now,
        caller: const CallUser(id: 'user-2', name: 'Remote Caller'),
        participants: const [],
        token: 'token-123',
        livekitUrl: 'wss://test.livekit.io',
      );
      const config = CallConfig(
        enabled: false,
        provider: 'livekit',
        pollIntervalMs: 5000,
        supportsAudio: true,
        supportsVideo: false,
        livekit: LiveKitConfig(url: 'wss://test.livekit.io'),
      );
      final callRepository = _FakeCallRepository(
        endCallError: StateError('end failed'),
      );
      var connectCalls = 0;
      var disconnectCalls = 0;

      final router = GoRouter(
        initialLocation: '/call',
        routes: [
          GoRoute(
            path: '/call',
            builder: (context, state) => CallScreen(
              args: CallScreenArgs(call: call, config: config),
              callRepository: callRepository,
              connectToRoom: (_, __, ___) async {
                connectCalls += 1;
                throw StateError('connect failed');
              },
              disconnectRoom: (_) async {
                disconnectCalls += 1;
                throw StateError('disconnect failed');
              },
            ),
          ),
          GoRoute(
            path: '/home',
            builder: (context, state) => const Scaffold(body: Text('Home')),
          ),
        ],
      );

      await tester.pumpWidget(
        BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: MaterialApp.router(routerConfig: router),
        ),
      );
      await tester.pump();
      await tester.pumpAndSettle();

      expect(connectCalls, 1);
      expect(callRepository.endCallCalls, 1);
      expect(disconnectCalls, 1);
      expect(find.text('Home'), findsOneWidget);
      expect(tester.takeException(), isNull);
    } finally {
      debugDefaultTargetPlatformOverride = null;
    }
  });

  testWidgets('polls call status and closes when the remote side ends', (
    tester,
  ) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.macOS;
    try {
      final authBloc = MockAuthBloc();
      final authState = AuthAuthenticated(
        user: User(id: 'user-1', name: 'User One'),
      );
      whenListen(
        authBloc,
        Stream<AuthState>.value(authState),
        initialState: authState,
      );
      addTearDown(authBloc.close);

      final now = DateTime.utc(2024, 1, 1);
      final call = CallSession(
        id: 'call-1',
        roomName: 'call-call-1',
        status: 'ACTIVE',
        isVideo: false,
        createdById: 'user-1',
        createdAt: now,
        updatedAt: now,
        caller: const CallUser(id: 'user-2', name: 'Remote Caller'),
        participants: const [],
        token: 'token-123',
        livekitUrl: 'wss://test.livekit.io',
      );
      final endedCall = CallSession(
        id: 'call-1',
        roomName: 'call-call-1',
        status: 'ENDED',
        isVideo: false,
        createdById: 'user-1',
        createdAt: now,
        updatedAt: now,
        endedAt: now.add(const Duration(minutes: 1)),
        caller: const CallUser(id: 'user-2', name: 'Remote Caller'),
        participants: const [],
        token: 'token-123',
        livekitUrl: 'wss://test.livekit.io',
      );
      const config = CallConfig(
        enabled: true,
        provider: 'livekit',
        pollIntervalMs: 5,
        supportsAudio: true,
        supportsVideo: false,
        livekit: LiveKitConfig(url: 'wss://test.livekit.io'),
      );
      final callRepository = _FakeCallRepository(getCallResult: endedCall);
      var disconnectCalls = 0;

      final router = GoRouter(
        initialLocation: '/call',
        routes: [
          GoRoute(
            path: '/call',
            builder: (context, state) => CallScreen(
              args: CallScreenArgs(call: call, config: config),
              callRepository: callRepository,
              connectToRoom: (_, __, ___) async {},
              disconnectRoom: (_) async {
                disconnectCalls += 1;
              },
            ),
          ),
          GoRoute(
            path: '/home',
            builder: (context, state) => const Scaffold(body: Text('Home')),
          ),
        ],
      );

      await tester.pumpWidget(
        BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: MaterialApp.router(routerConfig: router),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 10));
      await tester.pumpAndSettle();

      expect(callRepository.getCallCalls, greaterThanOrEqualTo(1));
      expect(callRepository.endCallCalls, 0);
      expect(disconnectCalls, 1);
      expect(find.text('Home'), findsOneWidget);
    } finally {
      debugDefaultTargetPlatformOverride = null;
    }
  });

  testWidgets('ending a pushed call pops back to the previous route', (
    tester,
  ) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.macOS;
    try {
      final authBloc = MockAuthBloc();
      final authState = AuthAuthenticated(
        user: User(id: 'user-1', name: 'User One'),
      );
      whenListen(
        authBloc,
        Stream<AuthState>.value(authState),
        initialState: authState,
      );
      addTearDown(authBloc.close);

      final now = DateTime.utc(2024, 1, 1);
      final call = CallSession(
        id: 'call-1',
        roomName: 'call-call-1',
        status: 'ACTIVE',
        isVideo: false,
        createdById: 'user-1',
        createdAt: now,
        updatedAt: now,
        caller: const CallUser(id: 'user-2', name: 'Remote Caller'),
        participants: const [],
        token: 'token-123',
        livekitUrl: 'wss://test.livekit.io',
      );
      const config = CallConfig(
        enabled: false,
        provider: 'livekit',
        pollIntervalMs: 5000,
        supportsAudio: true,
        supportsVideo: false,
        livekit: LiveKitConfig(url: 'wss://test.livekit.io'),
      );
      final callRepository = _FakeCallRepository(
        getCallResult: call,
        endCallResult: call,
      );
      var disconnectCalls = 0;

      final router = GoRouter(
        initialLocation: '/home',
        routes: [
          GoRoute(
            path: '/home',
            builder: (context, state) => Scaffold(
              body: TextButton(
                onPressed: () => context.push('/call'),
                child: const Text('Open call'),
              ),
            ),
          ),
          GoRoute(
            path: '/call',
            builder: (context, state) => CallScreen(
              args: CallScreenArgs(call: call, config: config),
              callRepository: callRepository,
              connectToRoom: (_, __, ___) async {},
              disconnectRoom: (_) async {
                disconnectCalls += 1;
              },
            ),
          ),
        ],
      );

      await tester.pumpWidget(
        BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: MaterialApp.router(routerConfig: router),
        ),
      );
      await tester.tap(find.text('Open call'));
      await tester.pumpAndSettle();

      expect(find.text('Remote Caller'), findsOneWidget);

      await tester.tap(find.byIcon(Icons.call_end));
      await tester.pumpAndSettle();

      expect(callRepository.endCallCalls, 1);
      expect(disconnectCalls, 1);
      expect(find.text('Open call'), findsOneWidget);
      expect(find.text('Remote Caller'), findsNothing);
    } finally {
      debugDefaultTargetPlatformOverride = null;
    }
  });

  testWidgets('keeps call visible when status polling fails', (tester) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.macOS;
    try {
      final authBloc = MockAuthBloc();
      final authState = AuthAuthenticated(
        user: User(id: 'user-1', name: 'User One'),
      );
      whenListen(
        authBloc,
        Stream<AuthState>.value(authState),
        initialState: authState,
      );
      addTearDown(authBloc.close);

      final now = DateTime.utc(2024, 1, 1);
      final call = CallSession(
        id: 'call-1',
        roomName: 'call-call-1',
        status: 'ACTIVE',
        isVideo: false,
        createdById: 'user-1',
        createdAt: now,
        updatedAt: now,
        caller: const CallUser(id: 'user-2', name: 'Remote Caller'),
        participants: const [],
        token: 'token-123',
        livekitUrl: 'wss://test.livekit.io',
      );
      const config = CallConfig(
        enabled: true,
        provider: 'livekit',
        pollIntervalMs: 5,
        supportsAudio: true,
        supportsVideo: false,
        livekit: LiveKitConfig(url: 'wss://test.livekit.io'),
      );
      final callRepository = _FakeCallRepository(
        getCallError: StateError('poll failed'),
      );

      final router = GoRouter(
        initialLocation: '/call',
        routes: [
          GoRoute(
            path: '/call',
            builder: (context, state) => CallScreen(
              args: CallScreenArgs(call: call, config: config),
              callRepository: callRepository,
              connectToRoom: (_, __, ___) async {},
              disconnectRoom: (_) async {},
            ),
          ),
          GoRoute(
            path: '/home',
            builder: (context, state) => const Scaffold(body: Text('Home')),
          ),
        ],
      );

      await tester.pumpWidget(
        BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: MaterialApp.router(routerConfig: router),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 10));

      expect(callRepository.getCallCalls, greaterThanOrEqualTo(1));
      expect(find.text('Remote Caller'), findsOneWidget);
      expect(find.text('Ringing...'), findsOneWidget);
      expect(tester.takeException(), isNull);

      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump();
    } finally {
      debugDefaultTargetPlatformOverride = null;
    }
  });

  testWidgets('prompts for permissions and opens settings when denied', (
    tester,
  ) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    try {
      final originalHandler = PermissionHandlerPlatform.instance;
      final mockHandler = _TestPermissionHandler([
        {
          Permission.microphone: PermissionStatus.denied,
          Permission.camera: PermissionStatus.denied,
        },
        {
          Permission.microphone: PermissionStatus.denied,
          Permission.camera: PermissionStatus.denied,
        },
      ]);
      PermissionHandlerPlatform.instance = mockHandler;
      addTearDown(() {
        PermissionHandlerPlatform.instance = originalHandler;
      });

      final authBloc = MockAuthBloc();
      final authState = AuthAuthenticated(
        user: User(id: 'user-1', name: 'User One'),
      );
      whenListen(
        authBloc,
        Stream<AuthState>.value(authState),
        initialState: authState,
      );
      addTearDown(authBloc.close);

      final now = DateTime.utc(2024, 1, 1);
      final call = CallSession(
        id: 'call-1',
        roomName: 'call-call-1',
        status: 'RINGING',
        isVideo: true,
        createdById: 'user-1',
        createdAt: now,
        updatedAt: now,
        caller: const CallUser(id: 'user-2', name: 'User Two'),
        participants: const [],
        token: 'token-123',
        livekitUrl: 'wss://test.livekit.io',
      );
      final config = CallConfig(
        enabled: false,
        provider: 'livekit',
        pollIntervalMs: 5000,
        supportsAudio: true,
        supportsVideo: true,
        livekit: const LiveKitConfig(url: 'wss://test.livekit.io'),
      );

      final router = GoRouter(
        initialLocation: '/call',
        routes: [
          GoRoute(
            path: '/call',
            builder: (context, state) => CallScreen(
              args: CallScreenArgs(call: call, config: config),
            ),
          ),
          GoRoute(
            path: '/home',
            builder: (context, state) => const SizedBox.shrink(),
          ),
        ],
      );

      await tester.pumpWidget(
        BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: MaterialApp.router(routerConfig: router),
        ),
      );

      await tester.pumpAndSettle();
      expect(find.text('Permissions required'), findsOneWidget);
      expect(find.text('Open settings'), findsOneWidget);

      await tester.tap(find.text('Open settings'));
      await tester.pumpAndSettle();

      expect(mockHandler.openSettingsCalled, isTrue);
      // Not while the settings are on screen: that request would be denied.
      expect(mockHandler.requestCount, 1);
      for (final state in [
        AppLifecycleState.inactive,
        AppLifecycleState.hidden,
        AppLifecycleState.paused,
        AppLifecycleState.hidden,
        AppLifecycleState.inactive,
        AppLifecycleState.resumed,
      ]) {
        tester.binding.handleAppLifecycleStateChanged(state);
      }
      await tester.pumpAndSettle();
      expect(mockHandler.requestCount, 2);
      expect(find.text('Permissions required'), findsNothing);
      await tester.pump(const Duration(seconds: 11));
    } finally {
      debugDefaultTargetPlatformOverride = null;
    }
  });

  testWidgets('ends call from permissions dialog when denied', (tester) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    try {
      final originalHandler = PermissionHandlerPlatform.instance;
      final mockHandler = _TestPermissionHandler([
        {
          Permission.microphone: PermissionStatus.denied,
          Permission.camera: PermissionStatus.denied,
        },
      ]);
      PermissionHandlerPlatform.instance = mockHandler;
      addTearDown(() {
        PermissionHandlerPlatform.instance = originalHandler;
      });

      final authBloc = MockAuthBloc();
      final authState = AuthAuthenticated(
        user: User(id: 'user-1', name: 'User One'),
      );
      whenListen(
        authBloc,
        Stream<AuthState>.value(authState),
        initialState: authState,
      );
      addTearDown(authBloc.close);

      final now = DateTime.utc(2024, 1, 1);
      final call = CallSession(
        id: 'call-1',
        roomName: 'call-call-1',
        status: 'RINGING',
        isVideo: true,
        createdById: 'user-1',
        createdAt: now,
        updatedAt: now,
        caller: const CallUser(id: 'user-2', name: 'User Two'),
        participants: const [],
        token: 'token-123',
        livekitUrl: 'wss://test.livekit.io',
      );
      final config = CallConfig(
        enabled: false,
        provider: 'livekit',
        pollIntervalMs: 5000,
        supportsAudio: true,
        supportsVideo: true,
        livekit: const LiveKitConfig(url: 'wss://test.livekit.io'),
      );

      final router = GoRouter(
        initialLocation: '/call',
        routes: [
          GoRoute(
            path: '/call',
            builder: (context, state) => CallScreen(
              args: CallScreenArgs(call: call, config: config),
            ),
          ),
          GoRoute(
            path: '/home',
            builder: (context, state) => const SizedBox.shrink(),
          ),
        ],
      );

      await tester.pumpWidget(
        BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: MaterialApp.router(routerConfig: router),
        ),
      );

      await tester.pumpAndSettle();
      expect(find.text('Permissions required'), findsOneWidget);

      await tester.tap(find.text('End call'));
      await tester.pumpAndSettle();

      expect(mockHandler.openSettingsCalled, isFalse);
      expect(mockHandler.requestCount, 1);
      expect(find.text('Permissions required'), findsNothing);
      await tester.pump(const Duration(seconds: 11));
    } finally {
      debugDefaultTargetPlatformOverride = null;
    }
  });

  group('a call that is left without the red button', () {
    final now = DateTime.utc(2024, 1, 1);
    late _FakeCallRepository repository;
    late GoRouter router;

    Future<void> openCall(
      WidgetTester tester, {
      required String status,
      Object? endCallError,
      DateTime? endedAt,
    }) async {
      final call = CallSession(
        id: 'call-1',
        roomName: 'call-call-1',
        status: status,
        isVideo: false,
        createdById: 'user-1',
        createdAt: now,
        updatedAt: now,
        endedAt: endedAt,
        caller: const CallUser(id: 'user-2', name: 'Remote Caller'),
        participants: const [],
        token: 'token-123',
        livekitUrl: 'wss://test.livekit.io',
      );
      repository = _FakeCallRepository(
        endCallResult: call,
        endCallError: endCallError,
      );
      router = GoRouter(
        initialLocation: '/call',
        routes: [
          GoRoute(
            path: '/call',
            builder: (context, state) => CallScreen(
              args: CallScreenArgs(
                call: call,
                config: const CallConfig(
                  enabled: false,
                  provider: 'livekit',
                  pollIntervalMs: 5000,
                  supportsAudio: true,
                  supportsVideo: true,
                ),
              ),
              callRepository: repository,
              connectToRoom: (_, _, _) async {},
              disconnectRoom: (_) async {},
            ),
          ),
          GoRoute(
            path: '/home',
            builder: (context, state) => const Scaffold(body: Text('Home')),
          ),
        ],
      );
      final authBloc = MockAuthBloc();
      whenListen(
        authBloc,
        const Stream<AuthState>.empty(),
        initialState: AuthAuthenticated(
          user: User(id: 'user-1', name: 'User One'),
        ),
      );
      await tester.pumpWidget(
        BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: MaterialApp.router(routerConfig: router),
        ),
      );
      await tester.pump();
    }

    testWidgets('ends on the server too', (tester) async {
      debugDefaultTargetPlatformOverride = TargetPlatform.macOS;
      try {
        await openCall(tester, status: 'ACTIVE');
        router.go('/home');
        await tester.pumpAndSettle();
        expect(find.text('Home'), findsOneWidget);
        expect(repository.endCallCalls, 1);
      } finally {
        debugDefaultTargetPlatformOverride = null;
      }
    });

    testWidgets('does not crash when the server cannot be told', (
      tester,
    ) async {
      debugDefaultTargetPlatformOverride = TargetPlatform.macOS;
      try {
        await openCall(
          tester,
          status: 'ACTIVE',
          endCallError: StateError('offline'),
        );
        router.go('/home');
        await tester.pumpAndSettle();
        expect(repository.endCallCalls, 1);
        expect(tester.takeException(), isNull);
      } finally {
        debugDefaultTargetPlatformOverride = null;
      }
    });

    testWidgets('is not ended twice', (tester) async {
      debugDefaultTargetPlatformOverride = TargetPlatform.macOS;
      try {
        await openCall(tester, status: 'ENDED', endedAt: now);
        router.go('/home');
        await tester.pumpAndSettle();
        expect(repository.endCallCalls, 0);
      } finally {
        debugDefaultTargetPlatformOverride = null;
      }
    });
  });
}
