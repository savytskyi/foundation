import 'dart:async';
import 'dart:convert';

import 'package:crypto/crypto.dart' show sha256;
import 'package:bloc_test/bloc_test.dart';
import 'package:flutter_facebook_auth/flutter_facebook_auth.dart' as fb;
// ignore: depend_on_referenced_packages
import 'package:flutter_facebook_auth_platform_interface/flutter_facebook_auth_platform_interface.dart'
    as fb_platform;
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:flutter_app/config/app_constants.dart' show APIKeys;
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/widgets/auth/google_web_sign_in_button.dart';
import 'package:flutter_app/widgets/auth/social_login_buttons.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_sign_in_platform_interface/google_sign_in_platform_interface.dart';
import 'package:mockito/mockito.dart';
import 'package:mocktail/mocktail.dart' as mocktail;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:sign_in_with_apple_platform_interface/sign_in_with_apple_platform_interface.dart';

import '../widget_test.mocks.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockApiClient extends mocktail.Mock implements ApiClient {}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late SignInWithApplePlatform originalPlatform;
  late FakeSignInWithApplePlatform fakePlatform;
  late GoogleSignInPlatform originalGooglePlatform;
  late FakeGoogleSignInPlatform fakeGooglePlatform;
  late fb.FacebookAuth originalFacebookAuth;
  late fb_platform.FacebookAuthPlatform originalFacebookPlatform;
  late FakeFacebookAuthPlatform fakeFacebookPlatform;
  late MockAuthRepository mockAuthRepository;
  late MockPushNotificationService mockPushNotificationService;
  late MockApiClient mockApiClient;

  Widget buildWithRealAuthBloc({bool isSignUp = false}) {
    return MaterialApp(
      home: BlocProviders.getTestApp(
        child: Scaffold(body: SocialLoginButtons(isSignUp: isSignUp)),
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
    );
  }

  Widget buildWithMockAuthBloc(MockAuthBloc authBloc, {bool isSignUp = false}) {
    return MaterialApp(
      home: Scaffold(
        body: RepositoryProvider<AuthRepository>.value(
          value: mockAuthRepository,
          child: BlocProvider<AuthBloc>.value(
            value: authBloc,
            child: SocialLoginButtons(isSignUp: isSignUp),
          ),
        ),
      ),
    );
  }

  void stubAuthBloc(
    MockAuthBloc authBloc,
    AuthState initialState, {
    Stream<AuthState>? stream,
  }) {
    mocktail.when(() => authBloc.state).thenReturn(initialState);
    whenListen(
      authBloc,
      stream ?? const Stream<AuthState>.empty(),
      initialState: initialState,
    );
  }

  void overrideTargetPlatform(TargetPlatform platform) {
    debugDefaultTargetPlatformOverride = platform;
  }

  setUp(() {
    PlatformHelper.debugAssumeSocialLoginConfigured = true;
    originalPlatform = SignInWithApplePlatform.instance;
    fakePlatform = FakeSignInWithApplePlatform();
    SignInWithApplePlatform.instance = fakePlatform;

    originalGooglePlatform = GoogleSignInPlatform.instance;
    fakeGooglePlatform = FakeGoogleSignInPlatform();
    GoogleSignInPlatform.instance = fakeGooglePlatform;

    originalFacebookAuth = fb.FacebookAuth.instance;
    originalFacebookPlatform = fb_platform.FacebookAuthPlatform.instance;
    fakeFacebookPlatform = FakeFacebookAuthPlatform();
    fb_platform.FacebookAuthPlatform.instance = fakeFacebookPlatform;
    fb.FacebookAuth.instance = fb.FacebookAuth.getInstance();

    SharedPreferences.setMockInitialValues({});

    mockAuthRepository = MockAuthRepository();
    mockPushNotificationService = MockPushNotificationService();
    mockApiClient = MockApiClient();
    mocktail
        .when(() => mockApiClient.get('/api/auth/apple'))
        .thenAnswer((_) async => {'native': true, 'web': true});

    when(mockAuthRepository.getCurrentUser()).thenAnswer((_) async => null);
    when(
      mockAuthRepository.sessionRejected,
    ).thenAnswer((_) => const Stream.empty());
    when(mockAuthRepository.logout()).thenAnswer((_) async {});
    when(mockAuthRepository.apiClient).thenReturn(mockApiClient);
    when(
      mockPushNotificationService.setApiClient(any),
    ).thenAnswer((_) async {});

    final user = User(
      id: 'user',
      name: 'Test User',
      email: 'test@example.com',
      emailVerified: true,
    );
    when(
      mockAuthRepository.loginWithApple(
        any,
        nonce: anyNamed('nonce'),
        name: anyNamed('name'),
      ),
    ).thenAnswer((_) async => user);
    when(mockAuthRepository.loginWithGoogle(any)).thenAnswer((_) async => user);
    when(
      mockAuthRepository.loginWithFacebook(any),
    ).thenAnswer((_) async => user);
  });

  tearDown(() {
    PlatformHelper.debugAssumeSocialLoginConfigured = false;
    SignInWithApplePlatform.instance = originalPlatform;
    GoogleSignInPlatform.instance = originalGooglePlatform;
    fb_platform.FacebookAuthPlatform.instance = originalFacebookPlatform;
    fb.FacebookAuth.instance = originalFacebookAuth;
    debugDefaultTargetPlatformOverride = null;
  });

  testWidgets('Apple sign-in uses web auth options on Android', (tester) async {
    overrideTargetPlatform(TargetPlatform.android);

    await tester.pumpWidget(buildWithRealAuthBloc());
    await tester.pump();

    await tester.tap(find.byIcon(Icons.apple));
    await tester.pumpAndSettle();

    expect(fakePlatform.lastWebAuthenticationOptions, isNotNull);
    expect(
      fakePlatform.lastWebAuthenticationOptions!.clientId,
      APIKeys.appleSIWAServiceId,
    );
    expect(
      fakePlatform.lastWebAuthenticationOptions!.redirectUri.toString(),
      APIKeys.appleSIWARedirectURI,
    );
    expect(fakePlatform.lastNonce, isNotNull);
    // Apple gets the hash, the backend the value it was made from.
    final rawNonce = fakePlatform.lastState!.replaceFirst('android:', '');
    expect(rawNonce, hasLength(32));
    expect(
      fakePlatform.lastNonce,
      sha256.convert(utf8.encode(rawNonce)).toString(),
    );
    verify(
      mockAuthRepository.loginWithApple(
        'token',
        nonce: rawNonce,
        name: 'Test User',
      ),
    ).called(1);

    debugDefaultTargetPlatformOverride = null;
  });

  testWidgets('Apple sign-in uses native options on iOS', (tester) async {
    overrideTargetPlatform(TargetPlatform.iOS);

    await tester.pumpWidget(buildWithRealAuthBloc());
    await tester.pump();

    await tester.tap(find.byIcon(Icons.apple));
    await tester.pumpAndSettle();

    expect(fakePlatform.lastWebAuthenticationOptions, isNull);
    expect(fakePlatform.lastNonce, isNotNull);
    expect(fakePlatform.lastState, isNull);
    final rawNonce =
        verify(
              mockAuthRepository.loginWithApple(
                'token',
                nonce: captureAnyNamed('nonce'),
                name: 'Test User',
              ),
            ).captured.single
            as String;
    expect(rawNonce, hasLength(32));
    expect(
      fakePlatform.lastNonce,
      sha256.convert(utf8.encode(rawNonce)).toString(),
    );

    debugDefaultTargetPlatformOverride = null;
  });

  testWidgets('Apple sign-in reports a missing identity token', (tester) async {
    overrideTargetPlatform(TargetPlatform.android);
    fakePlatform.identityToken = null;

    await tester.pumpWidget(buildWithRealAuthBloc());
    await tester.pump();

    await tester.tap(find.byIcon(Icons.apple));
    await tester.pumpAndSettle();

    expect(
      find.text('Apple sign-in failed: Failed to obtain Apple ID token'),
      findsOneWidget,
    );
    verifyNever(
      mockAuthRepository.loginWithApple(
        any,
        nonce: anyNamed('nonce'),
        name: anyNamed('name'),
      ),
    );

    debugDefaultTargetPlatformOverride = null;
  });

  testWidgets(
    'shows all available social buttons with sign-up copy on mobile',
    (tester) async {
      overrideTargetPlatform(TargetPlatform.android);
      final authBloc = MockAuthBloc();
      stubAuthBloc(authBloc, const AuthUnauthenticated());

      await tester.pumpWidget(buildWithMockAuthBloc(authBloc, isSignUp: true));
      await tester.pump();

      expect(find.text('Sign up with'), findsOneWidget);
      expect(find.byType(GoogleSignInButton), findsOneWidget);
      expect(find.byType(AppleSignInButton), findsOneWidget);
      expect(find.byType(FacebookSignInButton), findsOneWidget);

      debugDefaultTargetPlatformOverride = null;
    },
  );

  for (final platform in [TargetPlatform.iOS, TargetPlatform.macOS]) {
    testWidgets(
      'hides native Apple sign-in on ${platform.name} when disabled',
      (tester) async {
        overrideTargetPlatform(platform);
        mocktail
            .when(() => mockApiClient.get('/api/auth/apple'))
            .thenAnswer((_) async => {'native': false, 'web': true});
        final authBloc = MockAuthBloc();
        stubAuthBloc(authBloc, const AuthUnauthenticated());

        await tester.pumpWidget(buildWithMockAuthBloc(authBloc));
        await tester.pump();

        expect(find.byType(AppleSignInButton), findsNothing);
        expect(find.byType(GoogleSignInButton), findsOneWidget);
        expect(find.byType(FacebookSignInButton), findsOneWidget);
        debugDefaultTargetPlatformOverride = null;
      },
    );
  }

  testWidgets('Google sign-in dispatches the Google auth event', (
    tester,
  ) async {
    overrideTargetPlatform(TargetPlatform.android);
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, const AuthUnauthenticated());

    await tester.pumpWidget(buildWithMockAuthBloc(authBloc));
    await tester.tap(
      find.descendant(
        of: find.byType(GoogleSignInButton),
        matching: find.byType(InkWell),
      ),
    );
    await tester.pumpAndSettle();

    expect(fakeGooglePlatform.signOutCalls, 1);
    expect(fakeGooglePlatform.lastInitParams?.scopes, ['email', 'profile']);
    mocktail
        .verify(
          () => authBloc.add(
            const LoginWithGoogleEvent(idToken: 'google-id-token'),
          ),
        )
        .called(1);

    debugDefaultTargetPlatformOverride = null;
  });

  for (final (platform, asset) in [
    (TargetPlatform.android, 'assets/images/google_signin_android-web.png'),
    (TargetPlatform.iOS, 'assets/images/google_signin_ios.png'),
  ]) {
    testWidgets('Google sign-in uses the official $platform button', (
      tester,
    ) async {
      overrideTargetPlatform(platform);
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(body: GoogleSignInButton(isSignUp: false)),
        ),
      );
      await tester.pumpAndSettle();

      debugDefaultTargetPlatformOverride = null;

      final button = tester.widget<Image>(find.byType(Image));
      expect((button.image as AssetImage).assetName, asset);
      expect(button.fit, BoxFit.contain);
    });
  }

  testWidgets(
    'web Google sign-in forwards GIS ID tokens and removes its listener',
    (tester) async {
      mocktail.registerFallbackValue(
        const LoginWithGoogleEvent(idToken: 'unused'),
      );
      final authBloc = MockAuthBloc();
      stubAuthBloc(authBloc, const AuthUnauthenticated());
      final events = StreamController<GoogleSignInUserData?>.broadcast();
      addTearDown(events.close);
      fakeGooglePlatform.webEvents = events.stream;
      const clientId = 'test-client';

      final navigator = GlobalKey<NavigatorState>();
      Widget pageBody() => Scaffold(
        body: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: GoogleWebSignInButton(
            clientId: clientId,
            renderButton: () => const Text('GIS button'),
          ),
        ),
      );
      Widget page() => MaterialApp(navigatorKey: navigator, home: pageBody());

      await tester.pumpWidget(page());
      await tester.pumpAndSettle();
      expect(find.text('GIS button'), findsOneWidget);
      expect(fakeGooglePlatform.lastInitParams?.clientId, clientId);
      expect(fakeGooglePlatform.lastInitParams?.scopes, isEmpty);
      expect(fakeGooglePlatform.lastInitParams?.serverClientId, isNull);

      events.add(null);
      await tester.pumpAndSettle();
      mocktail.verifyNever(() => authBloc.add(mocktail.any()));

      events.add(GoogleSignInUserData(email: 'google@example.com', id: 'user'));
      await tester.pumpAndSettle();
      expect(find.text('Google sign-in returned no ID token.'), findsOneWidget);
      mocktail.verifyNever(() => authBloc.add(mocktail.any()));

      final credential = GoogleSignInUserData(
        email: 'google@example.com',
        id: 'user',
        idToken: 'gis-id-token',
      );
      events.add(credential);
      await tester.pumpAndSettle();
      mocktail
          .verify(
            () => authBloc.add(
              const LoginWithGoogleEvent(idToken: 'gis-id-token'),
            ),
          )
          .called(1);
      expect(fakeGooglePlatform.signInCalls, 0);
      expect(fakeGooglePlatform.signOutCalls, 0);

      await tester.pumpWidget(const SizedBox.shrink());
      expect(events.hasListener, isFalse);
      events.add(credential);
      await tester.pumpAndSettle();
      mocktail.verifyNever(() => authBloc.add(mocktail.any()));

      await tester.pumpWidget(page());
      await tester.pumpAndSettle();
      unawaited(
        navigator.currentState!.push<void>(
          MaterialPageRoute(builder: (_) => pageBody()),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.byType(GoogleWebSignInButton, skipOffstage: false),
        findsNWidgets(2),
      );
      expect(fakeGooglePlatform.initCalls, 1);
      events.add(credential);
      await tester.pumpAndSettle();
      mocktail
          .verify(
            () => authBloc.add(
              const LoginWithGoogleEvent(idToken: 'gis-id-token'),
            ),
          )
          .called(1);
    },
  );

  testWidgets('Google sign-in reports a missing ID token', (tester) async {
    overrideTargetPlatform(TargetPlatform.android);
    fakeGooglePlatform.tokenData = GoogleSignInTokenData(accessToken: 'access');
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, const AuthUnauthenticated());

    await tester.pumpWidget(buildWithMockAuthBloc(authBloc));
    await tester.tap(
      find.descendant(
        of: find.byType(GoogleSignInButton),
        matching: find.byType(InkWell),
      ),
    );
    await tester.pumpAndSettle();

    expect(
      find.text('Google sign-in failed: Failed to obtain Google ID token'),
      findsOneWidget,
    );
    mocktail.verifyNever(
      () =>
          authBloc.add(const LoginWithGoogleEvent(idToken: 'google-id-token')),
    );

    debugDefaultTargetPlatformOverride = null;
  });

  testWidgets('Facebook sign-in dispatches the Facebook auth event', (
    tester,
  ) async {
    overrideTargetPlatform(TargetPlatform.android);
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, const AuthUnauthenticated());

    await tester.pumpWidget(buildWithMockAuthBloc(authBloc));
    await tester.tap(
      find.descendant(
        of: find.byType(FacebookSignInButton),
        matching: find.byType(InkWell),
      ),
    );
    await tester.pumpAndSettle();

    expect(fakeFacebookPlatform.lastPermissions, ['email', 'public_profile']);
    mocktail
        .verify(
          () => authBloc.add(
            const LoginWithFacebookEvent(accessToken: 'facebook-token'),
          ),
        )
        .called(1);

    debugDefaultTargetPlatformOverride = null;
  });

  testWidgets('Facebook cancellation does not dispatch or show an error', (
    tester,
  ) async {
    overrideTargetPlatform(TargetPlatform.android);
    fakeFacebookPlatform.loginResult = fb_platform.LoginResult(
      status: fb_platform.LoginStatus.cancelled,
    );
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, const AuthUnauthenticated());

    await tester.pumpWidget(buildWithMockAuthBloc(authBloc));
    await tester.tap(
      find.descendant(
        of: find.byType(FacebookSignInButton),
        matching: find.byType(InkWell),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('Facebook sign-in failed'), findsNothing);
    mocktail.verifyNever(
      () => authBloc.add(
        const LoginWithFacebookEvent(accessToken: 'facebook-token'),
      ),
    );

    debugDefaultTargetPlatformOverride = null;
  });

  testWidgets('Facebook failure reports the platform message', (tester) async {
    overrideTargetPlatform(TargetPlatform.android);
    fakeFacebookPlatform.loginResult = fb_platform.LoginResult(
      status: fb_platform.LoginStatus.failed,
      message: 'permission denied',
    );
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, const AuthUnauthenticated());

    await tester.pumpWidget(buildWithMockAuthBloc(authBloc));
    await tester.tap(
      find.descendant(
        of: find.byType(FacebookSignInButton),
        matching: find.byType(InkWell),
      ),
    );
    await tester.pumpAndSettle();

    expect(
      find.text(
        'Facebook sign-in failed: Facebook login failed: permission denied',
      ),
      findsOneWidget,
    );
    mocktail.verifyNever(
      () => authBloc.add(
        const LoginWithFacebookEvent(accessToken: 'facebook-token'),
      ),
    );

    debugDefaultTargetPlatformOverride = null;
  });

  testWidgets('shows a loading indicator while auth is loading', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, const AuthLoading());

    await tester.pumpWidget(buildWithMockAuthBloc(authBloc));

    expect(find.byType(CircularProgressIndicator), findsOneWidget);
    expect(find.text('Sign in with'), findsNothing);
  });

  testWidgets('shows auth errors from the bloc listener', (tester) async {
    final controller = StreamController<AuthState>();
    final authBloc = MockAuthBloc();
    stubAuthBloc(
      authBloc,
      const AuthUnauthenticated(),
      stream: controller.stream,
    );
    addTearDown(controller.close);

    await tester.pumpWidget(buildWithMockAuthBloc(authBloc));

    controller.add(const AuthError(message: 'OAuth failed'));
    await tester.pump();

    expect(find.text('OAuth failed'), findsOneWidget);
  });

  testWidgets('hides social auth buttons on unsupported desktop platforms', (
    tester,
  ) async {
    overrideTargetPlatform(TargetPlatform.windows);

    await tester.pumpWidget(buildWithRealAuthBloc());

    expect(find.text('Sign in with'), findsNothing);
    expect(find.byType(GoogleSignInButton), findsNothing);
    expect(find.byType(AppleSignInButton), findsNothing);
    expect(find.byType(FacebookSignInButton), findsNothing);

    debugDefaultTargetPlatformOverride = null;
  });
}

class FakeSignInWithApplePlatform extends SignInWithApplePlatform {
  WebAuthenticationOptions? lastWebAuthenticationOptions;
  String? lastNonce;
  String? lastState;
  String? identityToken = 'token';

  @override
  Future<AuthorizationCredentialAppleID> getAppleIDCredential({
    required List<AppleIDAuthorizationScopes> scopes,
    WebAuthenticationOptions? webAuthenticationOptions,
    String? nonce,
    String? state,
  }) async {
    lastWebAuthenticationOptions = webAuthenticationOptions;
    lastNonce = nonce;
    lastState = state;
    return AuthorizationCredentialAppleID(
      userIdentifier: 'user',
      givenName: 'Test',
      familyName: 'User',
      authorizationCode: 'code',
      email: 'test@example.com',
      identityToken: identityToken,
      state: state,
    );
  }
}

class FakeGoogleSignInPlatform extends GoogleSignInPlatform {
  SignInInitParameters? lastInitParams;
  int signOutCalls = 0;
  int signInCalls = 0;
  int initCalls = 0;
  Stream<GoogleSignInUserData?>? webEvents;

  @override
  Stream<GoogleSignInUserData?>? get userDataEvents => webEvents;

  GoogleSignInUserData? signInUser = GoogleSignInUserData(
    email: 'google@example.com',
    id: 'google-user',
    displayName: 'Google User',
  );
  GoogleSignInTokenData tokenData = GoogleSignInTokenData(
    idToken: 'google-id-token',
    accessToken: 'google-access-token',
  );

  @override
  // ignore: deprecated_member_use
  bool get isMock => true;

  @override
  Future<void> init({
    List<String> scopes = const <String>[],
    SignInOption signInOption = SignInOption.standard,
    String? hostedDomain,
    String? clientId,
  }) async {
    lastInitParams = SignInInitParameters(
      scopes: scopes,
      signInOption: signInOption,
      hostedDomain: hostedDomain,
      clientId: clientId,
    );
  }

  @override
  Future<void> initWithParams(SignInInitParameters params) async {
    initCalls++;
    lastInitParams = params;
  }

  @override
  Future<void> signOut() async {
    signOutCalls += 1;
  }

  @override
  Future<GoogleSignInUserData?> signIn() async {
    signInCalls++;
    return signInUser;
  }

  @override
  Future<GoogleSignInTokenData> getTokens({
    required String email,
    bool? shouldRecoverAuth,
  }) async {
    return tokenData;
  }
}

class FakeFacebookAuthPlatform extends fb_platform.FacebookAuthPlatform {
  fb_platform.LoginResult loginResult = fb_platform.LoginResult(
    status: fb_platform.LoginStatus.success,
    accessToken: fb_platform.ClassicToken(
      declinedPermissions: const [],
      grantedPermissions: const ['email', 'public_profile'],
      userId: 'facebook-user',
      expires: DateTime.utc(2030),
      tokenString: 'facebook-token',
      applicationId: 'facebook-app',
    ),
  );
  List<String>? lastPermissions;

  @override
  bool get isWebSdkInitialized => true;

  @override
  Future<fb_platform.LoginResult> login({
    List<String> permissions = const ['email', 'public_profile'],
    fb_platform.LoginBehavior loginBehavior =
        fb_platform.LoginBehavior.dialogOnly,
    fb_platform.LoginTracking loginTracking = fb_platform.LoginTracking.enabled,
    String? nonce,
  }) async {
    lastPermissions = permissions;
    return loginResult;
  }

  @override
  Future<fb_platform.LoginResult> expressLogin() async => loginResult;

  @override
  Future<fb_platform.AccessToken?> get accessToken async =>
      loginResult.accessToken;

  @override
  Future<void> autoLogAppEventsEnabled(bool enabled) async {}

  @override
  Future<bool> get isAutoLogAppEventsEnabled async => false;

  @override
  Future<Map<String, dynamic>> getUserData({
    String fields = 'name,email,picture.width(200)',
  }) async {
    return const {};
  }

  @override
  Future<void> logOut() async {}

  @override
  Future<void> webAndDesktopInitialize({
    required String appId,
    required bool cookie,
    required bool xfbml,
    required String version,
  }) async {}
}
