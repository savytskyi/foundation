import 'dart:async';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/action/action_bloc.dart';
import 'package:flutter_app/blocs/action/action_event.dart';
import 'package:flutter_app/blocs/action/action_state.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:flutter_app/blocs/profile/profile_bloc.dart';
import 'package:flutter_app/blocs/profile/profile_event.dart';
import 'package:flutter_app/blocs/profile/profile_state.dart';
import 'package:flutter_app/blocs/store/store_bloc.dart';
import 'package:flutter_app/blocs/store/store_event.dart';
import 'package:flutter_app/blocs/store/store_state.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_event.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/blocs/support/support_bloc.dart';
import 'package:flutter_app/blocs/support/support_event.dart';
import 'package:flutter_app/blocs/support/support_state.dart';
import 'package:flutter_app/config/app_router.dart';
import 'package:flutter_app/models/call_config_model.dart';
import 'package:flutter_app/models/call_session_model.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/screens/action/action_screen.dart';
import 'package:flutter_app/screens/auth/bloc_login_screen.dart';
import 'package:flutter_app/screens/auth/email_verification_screen.dart';
import 'package:flutter_app/screens/auth/forgot_password_screen.dart';
import 'package:flutter_app/screens/auth/phone_verification_screen.dart';
import 'package:flutter_app/screens/auth/reset_password_screen.dart';
import 'package:flutter_app/screens/auth/signup_screen.dart';
import 'package:flutter_app/screens/call/call_screen.dart';
import 'package:flutter_app/screens/chat/chat_screen.dart';
import 'package:flutter_app/screens/main/main_tab_screen.dart';
import 'package:flutter_app/screens/profile/edit_profile_screen.dart';
import 'package:flutter_app/screens/profile/profile_screen.dart';
import 'package:flutter_app/screens/settings/delete_account_screen.dart';
import 'package:flutter_app/screens/settings/faq_screen.dart';
import 'package:flutter_app/screens/settings/legal_screen.dart';
import 'package:flutter_app/screens/settings/settings_screen.dart';
import 'package:flutter_app/screens/settings/support_screen.dart';
import 'package:flutter_app/screens/store/store_screen.dart';
import 'package:flutter_app/screens/subscription/add_payment_screen.dart';
import 'package:flutter_app/screens/subscription/payments_list_screen.dart';
import 'package:flutter_app/screens/subscription/subscriptions_screen.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/call_service.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
// ignore: depend_on_referenced_packages
import 'package:webview_flutter_platform_interface/webview_flutter_platform_interface.dart';

class MockActionBloc extends MockBloc<ActionEvent, ActionState>
    implements ActionBloc {}

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockAuthRepository extends Mock implements AuthRepository {}

class MockProfileBloc extends MockBloc<ProfileEvent, ProfileState>
    implements ProfileBloc {}

class MockStoreBloc extends MockBloc<StoreEvent, StoreState>
    implements StoreBloc {}

class MockSubscriptionBloc
    extends MockBloc<SubscriptionEvent, SubscriptionState>
    implements SubscriptionBloc {}

class MockSupportBloc extends MockBloc<SupportEvent, SupportState>
    implements SupportBloc {}

class FakeProfileEvent extends Fake implements ProfileEvent {}

class FakeStoreEvent extends Fake implements StoreEvent {}

class FakeSubscriptionEvent extends Fake implements SubscriptionEvent {}

class FakeSupportEvent extends Fake implements SupportEvent {}

class _RouterApiClient extends ApiClient {
  _RouterApiClient() : super(baseUrl: 'http://router-test');

  @override
  Future<dynamic> get(String endpoint) async {
    if (endpoint == '/api/calls/config') {
      return {
        'enabled': false,
        'provider': 'none',
        'pollIntervalMs': 5000,
        'supportsAudio': true,
        'supportsVideo': true,
      };
    }
    if (endpoint == '/api/chat/rooms/default') {
      return {'id': 'room-1', 'participants': const [], 'unreadCount': 0};
    }
    if (endpoint == '/api/chat/config') {
      return {'provider': 'simple', 'pollIntervalMs': 5000};
    }
    if (endpoint.startsWith('/api/chat/rooms/room-1/messages')) {
      return const [];
    }
    if (endpoint == '/api/settings/faqs') {
      return const [];
    }
    throw StateError('Unexpected GET $endpoint');
  }

  @override
  Future<dynamic> post(String endpoint, {Map<String, dynamic>? data}) async {
    if (endpoint.startsWith('/api/calls/') && endpoint.endsWith('/end')) {
      return {
        'id': 'call-ended',
        'roomName': 'room-ended',
        'status': 'ENDED',
        'isVideo': false,
        'createdById': 'user-1',
        'createdAt': DateTime.utc(2024).toIso8601String(),
        'updatedAt': DateTime.utc(2024).toIso8601String(),
      };
    }
    throw StateError('Unexpected POST $endpoint');
  }

  @override
  void close() {}
}

class _FakeWebViewPlatform extends WebViewPlatform {
  @override
  PlatformNavigationDelegate createPlatformNavigationDelegate(
    PlatformNavigationDelegateCreationParams params,
  ) {
    return _FakeNavigationDelegate(params);
  }

  @override
  PlatformWebViewController createPlatformWebViewController(
    PlatformWebViewControllerCreationParams params,
  ) {
    return _FakeWebViewController(params);
  }

  @override
  PlatformWebViewWidget createPlatformWebViewWidget(
    PlatformWebViewWidgetCreationParams params,
  ) {
    return _FakeWebViewWidget(params);
  }
}

class _FakeNavigationDelegate extends PlatformNavigationDelegate {
  _FakeNavigationDelegate(super.params) : super.implementation();

  @override
  Future<void> setOnHttpError(HttpResponseErrorCallback onHttpError) async {}

  @override
  Future<void> setOnPageStarted(PageEventCallback onPageStarted) async {}

  @override
  Future<void> setOnPageFinished(PageEventCallback onPageFinished) async {}

  @override
  Future<void> setOnWebResourceError(
    WebResourceErrorCallback onWebResourceError,
  ) async {}
}

class _FakeWebViewController extends PlatformWebViewController {
  _FakeWebViewController(super.params) : super.implementation();

  @override
  Future<void> setJavaScriptMode(JavaScriptMode javaScriptMode) async {}

  @override
  Future<void> setPlatformNavigationDelegate(
    PlatformNavigationDelegate handler,
  ) async {}

  @override
  Future<void> loadRequest(LoadRequestParams params) async {}
}

class _FakeWebViewWidget extends PlatformWebViewWidget {
  _FakeWebViewWidget(super.params) : super.implementation();

  @override
  Widget build(BuildContext context) => const SizedBox.shrink();
}

void main() {
  late MockAuthBloc authBloc;
  late MockAuthRepository authRepository;
  late WebViewPlatform? originalWebViewPlatform;

  setUpAll(() {
    registerFallbackValue(FakeProfileEvent());
    registerFallbackValue(FakeStoreEvent());
    registerFallbackValue(FakeSubscriptionEvent());
    registerFallbackValue(FakeSupportEvent());
  });

  setUp(() {
    authBloc = MockAuthBloc();
    authRepository = MockAuthRepository();
    BlocProviders.setApiClientForTests(_RouterApiClient());
    originalWebViewPlatform = WebViewPlatform.instance;
    WebViewPlatform.instance = _FakeWebViewPlatform();
  });

  tearDown(() {
    BlocProviders.resetForTests();
    if (originalWebViewPlatform != null) {
      WebViewPlatform.instance = originalWebViewPlatform!;
    }
  });

  void stubAuthState(AuthState state) {
    when(() => authBloc.state).thenReturn(state);
    whenListen(authBloc, Stream<AuthState>.empty(), initialState: state);
  }

  AuthAuthenticated authenticatedState() {
    return AuthAuthenticated(
      user: User(
        id: 'user-1',
        name: 'Test User',
        email: 'test@example.com',
        emailVerified: false,
      ),
    );
  }

  Future<AppRouter> pumpRouter(
    WidgetTester tester, {
    required AuthState state,
    required String location,
    ActionBloc? actionBloc,
    ProfileBloc? profileBloc,
    StoreBloc? storeBloc,
    SubscriptionBloc? subscriptionBloc,
    SupportBloc? supportBloc,
    Size? surfaceSize,
    Object? extra,
    bool pumpAfterBuild = true,
  }) async {
    if (surfaceSize != null) {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = surfaceSize;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });
    }
    stubAuthState(state);
    late AppRouter appRouter;

    Widget routerHost = RepositoryProvider<AuthRepository>.value(
      value: authRepository,
      child: BlocProvider<AuthBloc>.value(
        value: authBloc,
        child: Builder(
          builder: (context) {
            appRouter = AppRouter(context);
            appRouter.router.go(location, extra: extra);
            return MaterialApp.router(routerConfig: appRouter.router);
          },
        ),
      ),
    );

    if (actionBloc != null) {
      routerHost = BlocProvider<ActionBloc>.value(
        value: actionBloc,
        child: routerHost,
      );
    }
    if (profileBloc != null) {
      routerHost = BlocProvider<ProfileBloc>.value(
        value: profileBloc,
        child: routerHost,
      );
    }
    if (storeBloc != null) {
      routerHost = BlocProvider<StoreBloc>.value(
        value: storeBloc,
        child: routerHost,
      );
    }
    if (subscriptionBloc != null) {
      routerHost = BlocProvider<SubscriptionBloc>.value(
        value: subscriptionBloc,
        child: routerHost,
      );
    }
    if (supportBloc != null) {
      routerHost = BlocProvider<SupportBloc>.value(
        value: supportBloc,
        child: routerHost,
      );
    }

    await tester.pumpWidget(routerHost);
    if (pumpAfterBuild) {
      await tester.pump();
    }

    return appRouter;
  }

  MockActionBloc stubActionBloc() {
    final actionBloc = MockActionBloc();
    final initialState = ActionInitial();
    when(() => actionBloc.state).thenReturn(initialState);
    whenListen(
      actionBloc,
      Stream<ActionState>.empty(),
      initialState: initialState,
    );
    return actionBloc;
  }

  MockProfileBloc stubProfileBloc([ProfileState? state]) {
    final profileBloc = MockProfileBloc();
    final initialState = state ?? const ProfileLoading();
    when(() => profileBloc.state).thenReturn(initialState);
    whenListen(
      profileBloc,
      Stream<ProfileState>.empty(),
      initialState: initialState,
    );
    return profileBloc;
  }

  MockStoreBloc stubStoreBloc([StoreState? state]) {
    final storeBloc = MockStoreBloc();
    final initialState = state ?? StoreLoading();
    when(() => storeBloc.state).thenReturn(initialState);
    whenListen(
      storeBloc,
      Stream<StoreState>.empty(),
      initialState: initialState,
    );
    return storeBloc;
  }

  MockSubscriptionBloc stubSubscriptionBloc([SubscriptionState? state]) {
    final subscriptionBloc = MockSubscriptionBloc();
    final initialState = state ?? const SubscriptionLoading();
    when(() => subscriptionBloc.state).thenReturn(initialState);
    whenListen(
      subscriptionBloc,
      Stream<SubscriptionState>.empty(),
      initialState: initialState,
    );
    return subscriptionBloc;
  }

  MockSupportBloc stubSupportBloc([SupportState? state]) {
    final supportBloc = MockSupportBloc();
    final initialState = state ?? SupportInitial();
    when(() => supportBloc.state).thenReturn(initialState);
    whenListen(
      supportBloc,
      Stream<SupportState>.empty(),
      initialState: initialState,
    );
    return supportBloc;
  }

  CallScreenArgs endedCallArgs() {
    final now = DateTime.utc(2024);
    return CallScreenArgs(
      call: CallSession(
        id: 'call-ended',
        roomName: 'room-ended',
        status: 'ENDED',
        isVideo: false,
        createdById: 'user-1',
        createdAt: now,
        updatedAt: now,
        caller: const CallUser(id: 'user-2', name: 'Caller'),
      ),
      config: const CallConfig(
        enabled: false,
        provider: 'none',
        pollIntervalMs: 5000,
        supportsAudio: true,
        supportsVideo: true,
      ),
    );
  }

  String currentRouterPath(AppRouter appRouter) {
    return appRouter.router.routerDelegate.currentConfiguration.uri.path;
  }

  testWidgets('redirects unauthenticated users away from app routes', (
    tester,
  ) async {
    final appRouter = await pumpRouter(
      tester,
      state: const AuthUnauthenticated(),
      location: '/home/profile',
    );

    expect(currentRouterPath(appRouter), '/auth');
    expect(find.text('Flutter SaaS Template'), findsOneWidget);
  });

  testWidgets('redirects authenticated users away from auth shell routes', (
    tester,
  ) async {
    final appRouter = await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/auth/login',
    );

    expect(currentRouterPath(appRouter), '/home');
  });

  testWidgets('keeps password reset routes available while authenticated', (
    tester,
  ) async {
    final appRouter = await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/auth/reset-password/uid-1/token-2',
    );

    expect(currentRouterPath(appRouter), '/auth/reset-password/uid-1/token-2');
    final screen = tester.widget<ResetPasswordScreen>(
      find.byType(ResetPasswordScreen),
    );
    expect(screen.uid, 'uid-1');
    expect(screen.token, 'token-2');
  });

  testWidgets('builds unauthenticated auth child routes', (tester) async {
    await pumpRouter(
      tester,
      state: const AuthUnauthenticated(),
      location: '/auth/login',
    );
    expect(find.byType(BlocLoginScreen), findsOneWidget);

    await pumpRouter(
      tester,
      state: const AuthUnauthenticated(),
      location: '/auth/signup',
    );
    expect(find.byType(SignupScreen), findsOneWidget);

    await pumpRouter(
      tester,
      state: const AuthUnauthenticated(),
      location: '/auth/forgot-password',
    );
    expect(find.byType(ForgotPasswordScreen), findsOneWidget);
  });

  testWidgets('opens foreign links at the start page', (tester) async {
    for (final link in [
      'https://attacker.example/auth/reset-password/uid-1/token-2',
      'template.deeplink://call',
      'other.scheme://home/store',
    ]) {
      final appRouter = await pumpRouter(
        tester,
        state: const AuthUnauthenticated(),
        location: link,
      );
      expect(currentRouterPath(appRouter), '/auth', reason: link);
    }
  });

  testWidgets('continues to the linked page after sign-in, not after logout', (
    tester,
  ) async {
    final states = StreamController<AuthState>.broadcast();
    addTearDown(states.close);
    AuthState current = const AuthUnauthenticated();
    when(() => authBloc.state).thenAnswer((_) => current);
    when(() => authBloc.stream).thenAnswer((_) => states.stream);
    late AppRouter appRouter;
    await tester.pumpWidget(
      MultiBlocProvider(
        providers: [
          BlocProvider<AuthBloc>.value(value: authBloc),
          BlocProvider<ProfileBloc>.value(value: stubProfileBloc()),
        ],
        child: Builder(
          builder: (context) {
            appRouter = AppRouter(context)..router.go('/home/profile');
            return MaterialApp.router(routerConfig: appRouter.router);
          },
        ),
      ),
    );
    Future<void> become(AuthState state) async {
      current = state;
      states.add(state);
      await tester.pump();
      await tester.pump(const Duration(seconds: 1));
    }

    expect(currentRouterPath(appRouter), '/auth');
    await become(authenticatedState());
    expect(currentRouterPath(appRouter), '/home/profile');

    await become(const AuthUnauthenticated());
    expect(currentRouterPath(appRouter), '/auth');
    await become(authenticatedState());
    expect(currentRouterPath(appRouter), '/home');
  });

  testWidgets('normalizes deeplinks before auth route handling', (
    tester,
  ) async {
    final appRouter = await pumpRouter(
      tester,
      state: const AuthUnauthenticated(),
      location: 'template.deeplink://auth/reset-password/uid-1/token-2',
    );

    expect(currentRouterPath(appRouter), '/auth/reset-password/uid-1/token-2');
    expect(find.byType(ResetPasswordScreen), findsOneWidget);
  });

  testWidgets('root redirects according to authentication state', (
    tester,
  ) async {
    var appRouter = await pumpRouter(
      tester,
      state: const AuthUnauthenticated(),
      location: '/',
    );

    expect(currentRouterPath(appRouter), '/auth');

    appRouter = await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/',
    );

    expect(currentRouterPath(appRouter), '/home');
  });

  testWidgets('builds desktop top-level app destinations', (tester) async {
    final actionBloc = stubActionBloc();

    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/actions',
      actionBloc: actionBloc,
      surfaceSize: const Size(1024, 768),
    );

    expect(find.byType(ActionScreen), findsOneWidget);

    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/settings',
      surfaceSize: const Size(1024, 768),
    );

    expect(find.byType(SettingsScreen), findsOneWidget);
  });

  testWidgets('builds mobile top-level app destinations as tabs', (
    tester,
  ) async {
    final actionBloc = stubActionBloc();

    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/actions',
      actionBloc: actionBloc,
      surfaceSize: const Size(760, 1200),
    );

    expect(
      tester.widget<MainTabScreen>(find.byType(MainTabScreen)).initialIndex,
      1,
    );

    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/settings',
      actionBloc: actionBloc,
      surfaceSize: const Size(760, 1200),
    );

    expect(
      tester.widget<MainTabScreen>(find.byType(MainTabScreen)).initialIndex,
      2,
    );
  });

  testWidgets('builds call route when typed call details are provided', (
    tester,
  ) async {
    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/call',
      extra: endedCallArgs(),
      pumpAfterBuild: false,
    );

    final screen = tester.widget<CallScreen>(find.byType(CallScreen));
    expect(screen.args.call.id, 'call-ended');
    expect(screen.args.config.enabled, isFalse);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump(const Duration(seconds: 11));
  });

  testWidgets('renders missing call details when call route lacks args', (
    tester,
  ) async {
    await pumpRouter(tester, state: authenticatedState(), location: '/call');

    expect(find.text('Missing call details'), findsOneWidget);
  });

  testWidgets('builds nested app routes with authenticated user context', (
    tester,
  ) async {
    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/home/chat',
      surfaceSize: const Size(1200, 1000),
    );
    expect(find.byType(ChatScreen), findsOneWidget);

    final subscriptionBloc = stubSubscriptionBloc();
    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/home/subscriptions',
      subscriptionBloc: subscriptionBloc,
      surfaceSize: const Size(1200, 1000),
    );
    expect(find.byType(SubscriptionsScreen), findsOneWidget);
    verify(
      () => subscriptionBloc.add(
        const LoadUserSubscriptionDataEvent(userId: 'user-1'),
      ),
    ).called(1);

    final storeBloc = stubStoreBloc();
    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/home/store',
      storeBloc: storeBloc,
      surfaceSize: const Size(1200, 1000),
    );
    expect(
      tester.widget<StoreScreen>(find.byType(StoreScreen)).userId,
      'user-1',
    );
    verify(() => storeBloc.add(const StoreLoadRequested('user-1'))).called(1);

    final paymentsBloc = stubSubscriptionBloc();
    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/home/payments',
      subscriptionBloc: paymentsBloc,
      surfaceSize: const Size(1200, 1000),
    );
    expect(find.byType(PaymentsListScreen), findsOneWidget);
    verify(
      () => paymentsBloc.add(
        const LoadUserSubscriptionDataEvent(userId: 'user-1'),
      ),
    ).called(1);

    final addPaymentBloc = stubSubscriptionBloc(const SubscriptionInitial());
    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/home/payments/add',
      subscriptionBloc: addPaymentBloc,
      surfaceSize: const Size(1200, 1000),
    );
    expect(find.byType(AddPaymentScreen), findsOneWidget);
    expect(find.text('Loading payment options...'), findsOneWidget);
    verify(
      () => addPaymentBloc.add(
        const LoadUserSubscriptionDataEvent(userId: 'user-1'),
      ),
    ).called(1);

    final profileBloc = stubProfileBloc();
    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/home/profile',
      profileBloc: profileBloc,
      surfaceSize: const Size(1200, 1000),
    );
    expect(find.byType(ProfileScreen), findsOneWidget);
    verify(
      () => profileBloc.add(const LoadUserProfileEvent(userId: 'user-1')),
    ).called(1);

    final editProfileBloc = stubProfileBloc(
      ProfileLoaded(user: authenticatedState().user),
    );
    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/home/profile/edit',
      profileBloc: editProfileBloc,
      surfaceSize: const Size(1200, 1000),
    );
    expect(find.byType(EditProfileScreen), findsOneWidget);
  });

  testWidgets('builds settings sub-routes with their route configuration', (
    tester,
  ) async {
    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/home/settings/faq',
      surfaceSize: const Size(1200, 1000),
    );
    expect(find.byType(FAQScreen), findsOneWidget);

    final supportBloc = stubSupportBloc();
    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/home/settings/support',
      supportBloc: supportBloc,
      surfaceSize: const Size(1200, 1000),
    );
    expect(
      tester.widget<SupportScreen>(find.byType(SupportScreen)).isBugReport,
      isFalse,
    );

    final bugReportBloc = stubSupportBloc();
    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/home/settings/bug-report',
      supportBloc: bugReportBloc,
      surfaceSize: const Size(1200, 1000),
    );
    expect(
      tester.widget<SupportScreen>(find.byType(SupportScreen)).isBugReport,
      isTrue,
    );

    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/home/settings/delete-account',
      profileBloc: stubProfileBloc(),
      surfaceSize: const Size(1200, 1000),
    );
    expect(find.byType(DeleteAccountScreen), findsOneWidget);

    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/home/settings/legal-tos',
      surfaceSize: const Size(1200, 1000),
    );
    var legalScreen = tester.widget<LegalScreen>(find.byType(LegalScreen));
    expect(legalScreen.title, 'Terms of Service');
    expect(legalScreen.type, LegalScreenType.terms);

    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/home/settings/legal-pp',
      surfaceSize: const Size(1200, 1000),
    );
    legalScreen = tester.widget<LegalScreen>(find.byType(LegalScreen));
    expect(legalScreen.title, 'Privacy Policy');
    expect(legalScreen.type, LegalScreenType.privacy);
  });

  testWidgets('decodes phone verification route query parameters', (
    tester,
  ) async {
    await pumpRouter(
      tester,
      state: const AuthUnauthenticated(),
      location:
          '/auth/verify-phone?phone=%2B15551234567&name=Ada%20Lovelace&isRegistration=true',
    );

    final screen = tester.widget<PhoneVerificationScreen>(
      find.byType(PhoneVerificationScreen),
    );
    expect(screen.phoneNumber, '+15551234567');
    expect(screen.name, 'Ada Lovelace');
    expect(screen.isRegistration, isTrue);
  });

  testWidgets('passes in-app email verification route token to screen', (
    tester,
  ) async {
    final verification = Completer<bool>();

    when(
      () => authRepository.verifyEmailFromToken('home-token'),
    ).thenAnswer((_) => verification.future);

    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/home/verify-email?token=home-token',
    );

    expect(find.byType(EmailVerificationScreen), findsOneWidget);
    verify(() => authRepository.verifyEmailFromToken('home-token')).called(1);

    await tester.pumpWidget(const SizedBox.shrink());
    verification.complete(false);
    await tester.pump();
  });

  testWidgets('shows router error page for unknown authenticated routes', (
    tester,
  ) async {
    await pumpRouter(
      tester,
      state: authenticatedState(),
      location: '/not-a-real-route',
    );

    expect(find.text('Route not found: /not-a-real-route'), findsOneWidget);
  });

  testWidgets('allows authenticated users to open email verification links', (
    tester,
  ) async {
    final verification = Completer<bool>();

    stubAuthState(authenticatedState());
    when(
      () => authRepository.verifyEmailFromToken('abc123'),
    ).thenAnswer((_) => verification.future);

    await tester.pumpWidget(
      RepositoryProvider<AuthRepository>.value(
        value: authRepository,
        child: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: Builder(
            builder: (context) {
              final appRouter = AppRouter(context);
              appRouter.router.go('/auth/verify-email?token=abc123');
              return MaterialApp.router(routerConfig: appRouter.router);
            },
          ),
        ),
      ),
    );

    await tester.pump();

    expect(find.text('Verifying your email...'), findsOneWidget);
    verify(() => authRepository.verifyEmailFromToken('abc123')).called(1);

    await tester.pumpWidget(const SizedBox.shrink());
    verification.complete(false);
    await tester.pump();
  });

  testWidgets('passes decoded email verification token from route', (
    tester,
  ) async {
    final verification = Completer<bool>();

    stubAuthState(authenticatedState());
    when(
      () => authRepository.verifyEmailFromToken('abc+123&next=/profile?x=y'),
    ).thenAnswer((_) => verification.future);

    await tester.pumpWidget(
      RepositoryProvider<AuthRepository>.value(
        value: authRepository,
        child: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: Builder(
            builder: (context) {
              final appRouter = AppRouter(context);
              appRouter.router.go(
                '/auth/verify-email?token=abc%2B123%26next%3D%2Fprofile%3Fx%3Dy',
              );
              return MaterialApp.router(routerConfig: appRouter.router);
            },
          ),
        ),
      ),
    );

    await tester.pump();

    expect(find.text('Verifying your email...'), findsOneWidget);
    verify(
      () => authRepository.verifyEmailFromToken('abc+123&next=/profile?x=y'),
    ).called(1);

    await tester.pumpWidget(const SizedBox.shrink());
    verification.complete(false);
    await tester.pump();
  });

  test('AuthRouterNotifier notifies and cancels its subscription', () async {
    final controller = StreamController<AuthState>();
    when(() => authBloc.stream).thenAnswer((_) => controller.stream);
    final notifier = AuthRouterNotifier(authBloc);
    var notifications = 0;
    notifier.addListener(() {
      notifications += 1;
    });

    controller.add(const AuthLoading());
    await Future<void>.delayed(Duration.zero);

    expect(notifications, 1);

    notifier.dispose();
    controller.add(const AuthUnauthenticated());
    await Future<void>.delayed(Duration.zero);

    expect(notifications, 1);

    await controller.close();
  });
}
