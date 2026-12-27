import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/annotations.dart';
import 'package:mockito/mockito.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/models/call_config_model.dart';
import 'package:flutter_app/services/call_service.dart';
import 'package:flutter_app/services/push_notification_service.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_callkit_incoming/entities/entities.dart' show Event;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:bloc_test/bloc_test.dart';

import 'auth_bloc_test.mocks.dart';

class FakeAuthCallService implements CallService {
  ApiClient? apiClient;
  Object? initializeError;
  Object? unregisterVoipTokenError;
  int initializeCalls = 0;
  int resetCalls = 0;
  int unregisterVoipTokenCalls = 0;

  @override
  CallConfig? get config => null;

  @override
  void setNavigationHandler(void Function(CallScreenArgs args) handler) {}

  @override
  void setErrorHandler(void Function(String message) handler) {}

  @override
  void setCallKitClientForTests(CallKitClient client) {}

  @override
  Future<void> setApiClient(ApiClient apiClient) async {
    this.apiClient = apiClient;
  }

  @override
  Future<void> initialize() async {
    initializeCalls += 1;
    final error = initializeError;
    if (error != null) {
      throw error;
    }
  }

  @override
  Future<void> reset() async {
    resetCalls += 1;
  }

  @override
  Future<void> unregisterVoipToken() async {
    unregisterVoipTokenCalls += 1;
    final error = unregisterVoipTokenError;
    if (error != null) {
      throw error;
    }
  }

  @override
  Future<void> startOutgoingCall({
    required String participantId,
    bool isVideo = true,
  }) async {}

  @override
  Future<void> handleIncomingPush(Map<String, dynamic> data) async {}

  @override
  Future<void> handleCallKitEvent(
    Event eventName,
    Map<dynamic, dynamic> body,
  ) async {}
}

@GenerateMocks([AuthRepository, PushNotificationService, ApiClient])
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late MockAuthRepository mockAuthRepository;
  late MockPushNotificationService mockPushNotificationService;
  late MockApiClient mockApiClient;
  final user = User(id: '1', name: 'Test User', email: 'test@test.com');

  setUp(() {
    mockAuthRepository = MockAuthRepository();
    mockPushNotificationService = MockPushNotificationService();
    mockApiClient = MockApiClient();
    SharedPreferences.setMockInitialValues({}); // Clear prefs for each test

    when(
      mockAuthRepository.sessionRejected,
    ).thenAnswer((_) => const Stream.empty());
    when(mockAuthRepository.clearLocalSession()).thenAnswer((_) async {});

    // Stub the apiClient getter
    when(mockAuthRepository.apiClient).thenReturn(mockApiClient);
    when(
      mockPushNotificationService.setApiClient(any),
    ).thenAnswer((_) async {});
    when(
      mockPushNotificationService.unregisterCurrentToken(),
    ).thenAnswer((_) async {});
  });

  tearDown(() async {
    await CallService.instance.reset();
  });

  // Test initial state without automatic event dispatch
  test('initial state is AuthInitial', () {
    final authBloc = AuthBloc(
      authRepository: mockAuthRepository,
      pushNotificationService: mockPushNotificationService,
    );
    expect(authBloc.state, const AuthInitial());
    authBloc.close();
  });

  group('CheckCurrentUserEvent', () {
    AuthBloc build() => AuthBloc(
      authRepository: mockAuthRepository,
      pushNotificationService: mockPushNotificationService,
    );

    blocTest<AuthBloc, AuthState>(
      'is unauthenticated when nobody is signed in',
      setUp: () => when(
        mockAuthRepository.getCurrentUser(),
      ).thenAnswer((_) async => null),
      build: build,
      act: (bloc) => bloc.add(const CheckCurrentUserEvent()),
      expect: () => [const AuthUnauthenticated()],
    );

    blocTest<AuthBloc, AuthState>(
      'restores the signed-in user',
      setUp: () => when(
        mockAuthRepository.getCurrentUser(),
      ).thenAnswer((_) async => user),
      build: build,
      act: (bloc) => bloc.add(const CheckCurrentUserEvent()),
      expect: () => [AuthAuthenticated(user: user)],
    );

    blocTest<AuthBloc, AuthState>(
      'ends the session after an authoritative rejection',
      setUp: () => when(
        mockAuthRepository.getCurrentUser(),
      ).thenThrow(const ApiException('Unauthorized', statusCode: 401)),
      build: build,
      act: (bloc) => bloc.add(const CheckCurrentUserEvent()),
      expect: () => [const AuthUnauthenticated()],
      verify: (_) => verify(mockAuthRepository.clearLocalSession()).called(1),
    );

    for (final error in <Object>[
      const ApiException.network(),
      const ApiException('Server error', statusCode: 503),
      Exception('Keychain is locked'),
    ]) {
      blocTest<AuthBloc, AuthState>(
        'keeps the session on "$error"',
        setUp: () => when(mockAuthRepository.getCurrentUser()).thenThrow(error),
        build: build,
        act: (bloc) => bloc.add(const CheckCurrentUserEvent()),
        expect: () => [isA<AuthError>()],
        verify: (_) {
          verifyNever(mockAuthRepository.clearLocalSession());
          verifyNever(mockAuthRepository.logout());
        },
      );
    }

    blocTest<AuthBloc, AuthState>(
      'signs out when the repository reports a rejected session',
      setUp: () => when(
        mockAuthRepository.sessionRejected,
      ).thenAnswer((_) => Stream<void>.value(null)),
      build: build,
      seed: () => AuthAuthenticated(user: user),
      wait: const Duration(milliseconds: 10),
      expect: () => [const AuthUnauthenticated()],
    );

    blocTest<AuthBloc, AuthState>(
      'a slow start-up check does not replace a newer sign-in',
      setUp: () {
        when(mockAuthRepository.getCurrentUser()).thenAnswer(
          (_) => Future.delayed(const Duration(milliseconds: 30), () => null),
        );
        when(mockAuthRepository.login(any, any)).thenAnswer((_) async => user);
      },
      build: build,
      act: (bloc) => bloc
        ..add(const CheckCurrentUserEvent())
        ..add(const LoginEvent(email: 'test@test.com', password: 'password')),
      wait: const Duration(milliseconds: 60),
      expect: () => [const AuthLoading(), AuthAuthenticated(user: user)],
    );
  });

  group('LoginEvent', () {
    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthAuthenticated] on successful login',
      setUp: () {
        when(mockAuthRepository.login(any, any)).thenAnswer((_) async => user);
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(
        const LoginEvent(email: 'test@test.com', password: 'password'),
      ),
      expect: () => [const AuthLoading(), AuthAuthenticated(user: user)],
    );

    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthError] on failed login',
      setUp: () {
        when(
          mockAuthRepository.login(any, any),
        ).thenThrow(Exception('Login failed'));
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(
        const LoginEvent(email: 'test@test.com', password: 'password'),
      ),
      expect: () => [
        const AuthLoading(),
        isA<AuthError>().having((e) => e.message, 'message', 'Login failed'),
      ],
    );

    blocTest<AuthBloc, AuthState>(
      'keeps login successful when push notification initialization fails',
      setUp: () {
        when(mockAuthRepository.login(any, any)).thenAnswer((_) async => user);
        when(
          mockPushNotificationService.setApiClient(any),
        ).thenThrow(Exception('push unavailable'));
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(
        const LoginEvent(email: 'test@test.com', password: 'password'),
      ),
      expect: () => [const AuthLoading(), AuthAuthenticated(user: user)],
      verify: (_) {
        verify(
          mockPushNotificationService.setApiClient(mockApiClient),
        ).called(1);
      },
    );

    blocTest<AuthBloc, AuthState>(
      'initializes calls after successful login when a call service is supplied',
      setUp: () {
        when(mockAuthRepository.login(any, any)).thenAnswer((_) async => user);
        when(mockApiClient.get('/api/calls/config')).thenAnswer(
          (_) async => {
            'enabled': false,
            'provider': 'livekit',
            'pollIntervalMs': 5000,
            'supportsAudio': true,
            'supportsVideo': true,
          },
        );
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
        callService: CallService.instance,
      ),
      act: (bloc) => bloc.add(
        const LoginEvent(email: 'test@test.com', password: 'password'),
      ),
      expect: () => [const AuthLoading(), AuthAuthenticated(user: user)],
      verify: (_) {
        verify(
          mockPushNotificationService.setApiClient(mockApiClient),
        ).called(1);
        verify(mockApiClient.get('/api/calls/config')).called(1);
      },
    );

    blocTest<AuthBloc, AuthState>(
      'keeps login successful when call service initialization fails',
      setUp: () {
        when(mockAuthRepository.login(any, any)).thenAnswer((_) async => user);
      },
      build: () {
        final callService = FakeAuthCallService()
          ..initializeError = Exception('calls unavailable');
        return AuthBloc(
          authRepository: mockAuthRepository,
          pushNotificationService: mockPushNotificationService,
          callService: callService,
        );
      },
      act: (bloc) => bloc.add(
        const LoginEvent(email: 'test@test.com', password: 'password'),
      ),
      expect: () => [const AuthLoading(), AuthAuthenticated(user: user)],
    );
  });

  group('RegisterEvent', () {
    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthAuthenticated] on successful registration',
      setUp: () {
        when(
          mockAuthRepository.register(
            name: anyNamed('name'),
            email: anyNamed('email'),
            password: anyNamed('password'),
          ),
        ).thenAnswer((_) async => user);
      },
      build: () {
        return AuthBloc(
          authRepository: mockAuthRepository,
          pushNotificationService: mockPushNotificationService,
        );
      },
      act: (bloc) => bloc.add(
        const RegisterEvent(
          name: 'Test User',
          email: 'test@test.com',
          password: 'password',
        ),
      ),
      expect: () => [const AuthLoading(), AuthAuthenticated(user: user)],
    );

    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthError] on failed registration',
      setUp: () {
        when(
          mockAuthRepository.register(
            name: anyNamed('name'),
            email: anyNamed('email'),
            password: anyNamed('password'),
          ),
        ).thenThrow(Exception('Registration failed'));
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(
        const RegisterEvent(
          name: 'Test User',
          email: 'test@test.com',
          password: 'password',
        ),
      ),
      expect: () => [
        const AuthLoading(),
        isA<AuthError>().having(
          (e) => e.message,
          'message',
          'Registration failed',
        ),
      ],
    );
  });

  group('LogoutEvent', () {
    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthUnauthenticated] on successful logout',
      setUp: () {
        when(mockAuthRepository.logout()).thenAnswer((_) async {});
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(const LogoutEvent()),
      expect: () => [const AuthLoading(), const AuthUnauthenticated()],
      verify: (_) {
        verifyInOrder([
          mockPushNotificationService.unregisterCurrentToken(),
          mockAuthRepository.logout(),
        ]);
      },
    );

    blocTest<AuthBloc, AuthState>(
      'continues logout when push token unregister fails',
      setUp: () {
        when(
          mockPushNotificationService.unregisterCurrentToken(),
        ).thenThrow(Exception('Unregister failed'));
        when(mockAuthRepository.logout()).thenAnswer((_) async {});
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(const LogoutEvent()),
      expect: () => [const AuthLoading(), const AuthUnauthenticated()],
      verify: (_) {
        verify(mockAuthRepository.logout()).called(1);
      },
    );

    blocTest<AuthBloc, AuthState>(
      'continues logout when VoIP token unregister fails',
      setUp: () {
        when(mockAuthRepository.logout()).thenAnswer((_) async {});
      },
      build: () {
        final callService = FakeAuthCallService()
          ..unregisterVoipTokenError = Exception('VoIP unregister failed');
        return AuthBloc(
          authRepository: mockAuthRepository,
          pushNotificationService: mockPushNotificationService,
          callService: callService,
        );
      },
      act: (bloc) => bloc.add(const LogoutEvent()),
      expect: () => [const AuthLoading(), const AuthUnauthenticated()],
      verify: (_) {
        verify(mockAuthRepository.logout()).called(1);
      },
    );

    blocTest<AuthBloc, AuthState>(
      'signs out on this device even when the repository logout fails',
      setUp: () {
        when(mockAuthRepository.logout()).thenThrow(Exception('Logout failed'));
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(const LogoutEvent()),
      expect: () => [const AuthLoading(), const AuthUnauthenticated()],
      verify: (_) {
        verify(mockPushNotificationService.unregisterCurrentToken()).called(1);
        verify(mockAuthRepository.logout()).called(1);
      },
    );
  });

  group('ForgotPasswordEvent', () {
    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthPasswordResetSent] on successful password reset request',
      setUp: () {
        when(mockAuthRepository.forgotPassword(any)).thenAnswer((_) async {});
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) =>
          bloc.add(const ForgotPasswordEvent(email: 'test@test.com')),
      expect: () => [
        const AuthLoading(),
        const AuthPasswordResetSent(email: 'test@test.com'),
      ],
    );

    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthError] on failed password reset request',
      setUp: () {
        when(
          mockAuthRepository.forgotPassword(any),
        ).thenThrow(Exception('Reset failed'));
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) =>
          bloc.add(const ForgotPasswordEvent(email: 'test@test.com')),
      expect: () => [
        const AuthLoading(),
        isA<AuthError>().having((e) => e.message, 'message', 'Reset failed'),
      ],
    );
  });

  group('ConfirmPasswordResetEvent', () {
    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthPasswordResetComplete] on successful password reset confirmation',
      setUp: () {
        when(
          mockAuthRepository.confirmPasswordReset(
            uid: anyNamed('uid'),
            token: anyNamed('token'),
            newPassword: anyNamed('newPassword'),
          ),
        ).thenAnswer((_) async {});
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(
        const ConfirmPasswordResetEvent(
          uid: 'uid',
          token: 'token',
          newPassword: 'password123',
        ),
      ),
      expect: () => [const AuthLoading(), const AuthPasswordResetComplete()],
    );

    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthError] on failed password reset confirmation',
      setUp: () {
        when(
          mockAuthRepository.confirmPasswordReset(
            uid: anyNamed('uid'),
            token: anyNamed('token'),
            newPassword: anyNamed('newPassword'),
          ),
        ).thenThrow(Exception('Reset confirm failed'));
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(
        const ConfirmPasswordResetEvent(
          uid: 'uid',
          token: 'token',
          newPassword: 'password123',
        ),
      ),
      expect: () => [
        const AuthLoading(),
        isA<AuthError>().having(
          (e) => e.message,
          'message',
          'Reset confirm failed',
        ),
      ],
    );
  });

  group('RequestPhoneLoginEvent', () {
    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthPhoneCodeSent] on successful phone verification request',
      setUp: () {
        when(
          mockAuthRepository.requestPhoneLogin(
            any,
            turnstileToken: anyNamed('turnstileToken'),
          ),
        ).thenAnswer((_) async {});
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(
        const RequestPhoneLoginEvent(
          phoneNumber: '+1234567890',
          turnstileToken: 'turnstile-token',
        ),
      ),
      expect: () => [
        const AuthLoading(),
        const AuthPhoneCodeSent(phoneNumber: '+1234567890'),
      ],
    );

    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthError] on failed phone verification request',
      setUp: () {
        when(
          mockAuthRepository.requestPhoneLogin(
            any,
            turnstileToken: anyNamed('turnstileToken'),
          ),
        ).thenThrow(Exception('Phone request failed'));
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(
        const RequestPhoneLoginEvent(
          phoneNumber: '+1234567890',
          turnstileToken: 'turnstile-token',
        ),
      ),
      expect: () => [
        const AuthLoading(),
        isA<AuthError>().having(
          (e) => e.message,
          'message',
          'Phone request failed',
        ),
      ],
    );
  });

  group('VerifyPhoneLoginEvent', () {
    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthAuthenticated] on successful phone verification',
      setUp: () {
        when(
          mockAuthRepository.verifyPhoneLogin(any, any, name: anyNamed('name')),
        ).thenAnswer((_) async => user);
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(
        const VerifyPhoneLoginEvent(
          phoneNumber: '+1234567890',
          verificationCode: '123456',
        ),
      ),
      expect: () => [const AuthLoading(), AuthAuthenticated(user: user)],
    );

    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthError] on failed phone verification',
      setUp: () {
        when(
          mockAuthRepository.verifyPhoneLogin(any, any, name: anyNamed('name')),
        ).thenThrow(Exception('Verification failed'));
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(
        const VerifyPhoneLoginEvent(
          phoneNumber: '+1234567890',
          verificationCode: '123456',
        ),
      ),
      expect: () => [
        const AuthLoading(),
        isA<AuthError>().having(
          (e) => e.message,
          'message',
          'Verification failed',
        ),
      ],
    );

    blocTest<AuthBloc, AuthState>(
      'passes name when verifying phone registration',
      setUp: () {
        when(
          mockAuthRepository.verifyPhoneLogin(any, any, name: anyNamed('name')),
        ).thenAnswer((_) async => user);
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(
        const VerifyPhoneLoginEvent(
          phoneNumber: '+1234567890',
          verificationCode: '123456',
          name: 'Test User',
        ),
      ),
      expect: () => [const AuthLoading(), AuthAuthenticated(user: user)],
      verify: (_) {
        verify(
          mockAuthRepository.verifyPhoneLogin(
            '+1234567890',
            '123456',
            name: 'Test User',
          ),
        ).called(1);
      },
    );
  });

  group('RegisterWithPhoneEvent', () {
    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthPhoneCodeSent] on successful phone registration',
      setUp: () {
        when(
          mockAuthRepository.requestPhoneLogin(
            any,
            turnstileToken: anyNamed('turnstileToken'),
          ),
        ).thenAnswer((_) async {});
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(
        const RegisterWithPhoneEvent(
          name: 'Test User',
          phoneNumber: '+1234567890',
          turnstileToken: 'turnstile-token',
        ),
      ),
      expect: () => [
        const AuthLoading(),
        const AuthPhoneCodeSent(
          phoneNumber: '+1234567890',
          name: 'Test User',
          isRegistration: true,
        ),
      ],
    );

    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthError] on failed phone registration',
      setUp: () {
        when(
          mockAuthRepository.requestPhoneLogin(
            any,
            turnstileToken: anyNamed('turnstileToken'),
          ),
        ).thenThrow(Exception('Phone registration failed'));
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(
        const RegisterWithPhoneEvent(
          name: 'Test User',
          phoneNumber: '+1234567890',
          turnstileToken: 'turnstile-token',
        ),
      ),
      expect: () => [
        const AuthLoading(),
        isA<AuthError>().having(
          (e) => e.message,
          'message',
          'Phone registration failed',
        ),
      ],
    );
  });

  group('LoginWithGoogleEvent', () {
    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthAuthenticated] on successful Google login',
      setUp: () {
        when(
          mockAuthRepository.loginWithGoogle(any),
        ).thenAnswer((_) async => user);
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) =>
          bloc.add(const LoginWithGoogleEvent(idToken: 'google_token')),
      expect: () => [const AuthLoading(), AuthAuthenticated(user: user)],
    );

    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthError] on failed Google login',
      setUp: () {
        when(
          mockAuthRepository.loginWithGoogle(any),
        ).thenThrow(Exception('Google login failed'));
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) =>
          bloc.add(const LoginWithGoogleEvent(idToken: 'google_token')),
      expect: () => [
        const AuthLoading(),
        isA<AuthError>().having(
          (e) => e.message,
          'message',
          'Google login failed',
        ),
      ],
    );
  });

  group('LoginWithAppleEvent', () {
    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthAuthenticated] on successful Apple login',
      setUp: () {
        when(
          mockAuthRepository.loginWithApple(
            any,
            nonce: anyNamed('nonce'),
            name: anyNamed('name'),
          ),
        ).thenAnswer((_) async => user);
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(
        const LoginWithAppleEvent(
          idToken: 'apple_token',
          nonce: 'nonce',
          name: 'John Doe',
        ),
      ),
      expect: () => [const AuthLoading(), AuthAuthenticated(user: user)],
    );

    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthError] on failed Apple login',
      setUp: () {
        when(
          mockAuthRepository.loginWithApple(
            any,
            nonce: anyNamed('nonce'),
            name: anyNamed('name'),
          ),
        ).thenThrow(Exception('Apple login failed'));
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(
        const LoginWithAppleEvent(idToken: 'apple_token', nonce: 'nonce'),
      ),
      expect: () => [
        const AuthLoading(),
        isA<AuthError>().having(
          (e) => e.message,
          'message',
          'Apple login failed',
        ),
      ],
    );
  });

  group('LoginWithFacebookEvent', () {
    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthAuthenticated] on successful Facebook login',
      setUp: () {
        when(
          mockAuthRepository.loginWithFacebook(any),
        ).thenAnswer((_) async => user);
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) =>
          bloc.add(const LoginWithFacebookEvent(accessToken: 'facebook_token')),
      expect: () => [const AuthLoading(), AuthAuthenticated(user: user)],
    );

    blocTest<AuthBloc, AuthState>(
      'emits [AuthLoading, AuthError] on failed Facebook login',
      setUp: () {
        when(
          mockAuthRepository.loginWithFacebook(any),
        ).thenThrow(Exception('Facebook login failed'));
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) =>
          bloc.add(const LoginWithFacebookEvent(accessToken: 'facebook_token')),
      expect: () => [
        const AuthLoading(),
        isA<AuthError>().having(
          (e) => e.message,
          'message',
          'Facebook login failed',
        ),
      ],
    );
  });

  group('RefreshCurrentUserEvent', () {
    blocTest<AuthBloc, AuthState>(
      'emits [AuthAuthenticated] on successful user refresh',
      setUp: () {
        when(mockAuthRepository.getCurrentUser()).thenAnswer((_) async => user);
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(const RefreshCurrentUserEvent()),
      expect: () => [AuthAuthenticated(user: user)],
    );

    blocTest<AuthBloc, AuthState>(
      'stays signed in when a refresh fails',
      setUp: () {
        when(
          mockAuthRepository.getCurrentUser(),
        ).thenThrow(Exception('Refresh failed'));
      },
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      act: (bloc) => bloc.add(const RefreshCurrentUserEvent()),
      seed: () => AuthAuthenticated(user: user),
      expect: () => const <AuthState>[],
    );
  });

  group('ClearErrorEvent', () {
    blocTest<AuthBloc, AuthState>(
      'emits [AuthUnauthenticated] when current state is AuthError',
      build: () => AuthBloc(
        authRepository: mockAuthRepository,
        pushNotificationService: mockPushNotificationService,
      ),
      seed: () => const AuthError(message: 'Some error'),
      act: (bloc) => bloc.add(const ClearErrorEvent()),
      expect: () => [const AuthUnauthenticated()],
    );
  });
}
