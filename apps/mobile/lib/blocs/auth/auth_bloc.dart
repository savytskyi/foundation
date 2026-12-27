import 'package:flutter_app/config/app_config.dart';
import 'dart:async';

import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/attribution_service.dart';
import 'package:flutter_app/services/call_service.dart';
import 'package:flutter_app/services/consent_service.dart';
import 'package:flutter_app/services/iap_service.dart';
import 'package:flutter_app/services/push_notification_service.dart';
import 'package:flutter_app/services/session_storage.dart';
import 'package:flutter_app/utils/app_analytics.dart';
import 'package:flutter_app/utils/app_logger.dart';

class AuthBloc extends Bloc<AuthEvent, AuthState> {
  final AuthRepository _authRepository;
  final PushNotificationService? _pushNotificationService;
  final CallService? _callService;
  late final StreamSubscription<void> _sessionRejectedSubscription;

  /// Signing out offline should not take long.
  static const _unregisterTimeout = Duration(seconds: 5);

  /// Counts sign-ins and sign-outs. A profile request that started before the
  /// latest one must not change the state any more.
  int _sessionChanges = 0;

  AuthBloc({
    required AuthRepository authRepository,
    PushNotificationService? pushNotificationService,
    CallService? callService,
  }) : _authRepository = authRepository,
       _pushNotificationService = pushNotificationService,
       _callService = callService,
       super(const AuthInitial()) {
    on<CheckCurrentUserEvent>(_onCheckCurrentUser);
    on<LoginEvent>(_onLogin);
    on<RegisterEvent>(_onRegister);
    on<LogoutEvent>(_onLogout);
    on<ForgotPasswordEvent>(_onForgotPassword);
    on<ConfirmPasswordResetEvent>(_onConfirmPasswordReset);
    on<RequestPhoneLoginEvent>(_onRequestPhoneLogin);
    on<VerifyPhoneLoginEvent>(_onVerifyPhoneLogin);
    on<RegisterWithPhoneEvent>(_onRegisterWithPhone);
    on<LoginWithGoogleEvent>(_onLoginWithGoogle);
    on<LoginWithAppleEvent>(_onLoginWithApple);
    on<LoginWithFacebookEvent>(_onLoginWithFacebook);
    on<RefreshCurrentUserEvent>(_onRefreshCurrentUser);
    on<ClearErrorEvent>(_onClearError);
    on<SessionEndedEvent>(_onSessionEnded);

    _sessionRejectedSubscription = _authRepository.sessionRejected.listen(
      (_) => add(
        SessionEndedEvent(
          storageGeneration: SessionStorage.instance.generation,
        ),
      ),
    );
  }

  @override
  Future<void> close() async {
    await _sessionRejectedSubscription.cancel();
    return super.close();
  }

  Future<void> _onCheckCurrentUser(
    CheckCurrentUserEvent event,
    Emitter<AuthState> emit,
  ) async {
    final sessionChanges = _sessionChanges;
    // On a slow network the check below takes many seconds. Somebody who is
    // signed in must not look at the sign-in screen meanwhile.
    final cachedUser = state is AuthInitial ? await _readCachedUser() : null;
    if (sessionChanges != _sessionChanges) return;
    if (cachedUser != null) emit(AuthAuthenticated(user: cachedUser));

    try {
      final user = await _authRepository.getCurrentUser();
      if (sessionChanges != _sessionChanges) return;

      if (user == null) {
        emit(const AuthUnauthenticated());
        return;
      }
      emit(AuthAuthenticated(user: user));
      await _onUserAuthenticated(user);
    } catch (e) {
      AppLogger.logError('AuthBloc._onCheckCurrentUser', e);
      if (sessionChanges != _sessionChanges) return;

      if (e is ApiException && e.isUnauthorized) {
        await _endLocalSession(emit);
      } else {
        // Tokens are kept: the next start or resume tries again.
        emit(AuthError(message: describeError(e)));
      }
    }
  }

  Future<User?> _readCachedUser() async {
    try {
      return await _authRepository.getCachedUser();
    } catch (e) {
      AppLogger.logError('AuthBloc._readCachedUser', e);
      return null;
    }
  }

  Future<void> _onLogin(LoginEvent event, Emitter<AuthState> emit) async {
    emit(const AuthLoading());
    try {
      final user = await _authRepository.login(event.email, event.password);
      _sessionChanges++;
      emit(AuthAuthenticated(user: user));
      await _onUserAuthenticated(user, loginMethod: 'email');
    } catch (e) {
      AppLogger.logError('AuthBloc._onLogin', e);
      emit(AuthError(message: describeError(e)));
    }
  }

  Future<void> _onRegister(RegisterEvent event, Emitter<AuthState> emit) async {
    emit(const AuthLoading());
    try {
      final user = await _authRepository.register(
        name: event.name,
        email: event.email,
        password: event.password,
      );
      _sessionChanges++;
      emit(AuthAuthenticated(user: user));
      await _onUserAuthenticated(user, loginMethod: 'email');
    } catch (e) {
      AppLogger.logError('AuthBloc._onRegister', e);
      emit(AuthError(message: describeError(e)));
    }
  }

  Future<void> _onLogout(LogoutEvent event, Emitter<AuthState> emit) async {
    _sessionChanges++;
    emit(const AuthLoading());
    // The server only accepts this while the session is still valid.
    await _unregisterPushTokens();
    try {
      await _authRepository.logout();
    } catch (e) {
      AppLogger.logError('AuthBloc._onLogout', e);
    }
    await _endLocalSession(emit);
  }

  Future<void> _onSessionEnded(
    SessionEndedEvent event,
    Emitter<AuthState> emit,
  ) async {
    if (event.storageGeneration != null &&
        event.storageGeneration != SessionStorage.instance.generation) {
      return;
    }
    await _endLocalSession(emit, clearStorage: event.storageGeneration == null);
  }

  /// Removes everything that belongs to the signed-in account. No step may
  /// prevent the next one, or the user would stay half signed in.
  Future<void> _endLocalSession(
    Emitter<AuthState> emit, {
    AuthState endState = const AuthUnauthenticated(),
    bool clearStorage = true,
  }) async {
    final sessionChanges = ++_sessionChanges;
    final steps = <String, FutureOr<void> Function()>{
      if (clearStorage) 'session': _authRepository.clearLocalSession,
      'calls': () => _callService?.reset(),
      if (AppConfig.billingEnabled) 'purchases': () => IAPService().reset(),
      'analytics': () => AppAnalytics().logout(),
      'attribution': () => AttributionService().startOver(),
    };
    for (final step in steps.entries) {
      if (sessionChanges != _sessionChanges) return;
      try {
        await step.value();
      } catch (e) {
        AppLogger.logError('AuthBloc._endLocalSession.${step.key}', e);
      }
    }
    if (sessionChanges == _sessionChanges) emit(endState);
  }

  Future<void> _unregisterPushTokens() async {
    try {
      await _pushNotificationService?.unregisterCurrentToken().timeout(
        _unregisterTimeout,
      );
    } catch (e) {
      AppLogger.logError('AuthBloc._unregisterPushTokens.fcm', e);
    }

    try {
      await _callService?.unregisterVoipToken().timeout(_unregisterTimeout);
    } catch (e) {
      AppLogger.logError('AuthBloc._unregisterPushTokens.voip', e);
    }
  }

  Future<void> _onForgotPassword(
    ForgotPasswordEvent event,
    Emitter<AuthState> emit,
  ) async {
    emit(const AuthLoading());
    try {
      await _authRepository.forgotPassword(event.email);
      emit(AuthPasswordResetSent(email: event.email));
    } catch (e) {
      AppLogger.logError('AuthBloc._onForgotPassword', e);
      emit(AuthError(message: describeError(e)));
    }
  }

  Future<void> _onConfirmPasswordReset(
    ConfirmPasswordResetEvent event,
    Emitter<AuthState> emit,
  ) async {
    emit(const AuthLoading());
    try {
      await _authRepository.confirmPasswordReset(
        uid: event.uid,
        token: event.token,
        newPassword: event.newPassword,
      );
      await _endLocalSession(emit, endState: const AuthPasswordResetComplete());
    } catch (e) {
      AppLogger.logError('AuthBloc._onConfirmPasswordReset', e);
      emit(AuthError(message: describeError(e)));
    }
  }

  Future<void> _onRequestPhoneLogin(
    RequestPhoneLoginEvent event,
    Emitter<AuthState> emit,
  ) async {
    emit(const AuthLoading());
    try {
      await _authRepository.requestPhoneLogin(
        event.phoneNumber,
        turnstileToken: event.turnstileToken,
      );
      emit(AuthPhoneCodeSent(phoneNumber: event.phoneNumber));
    } catch (e) {
      AppLogger.logError('AuthBloc._onRequestPhoneLogin', e);
      emit(AuthError(message: describeError(e)));
    }
  }

  Future<void> _onVerifyPhoneLogin(
    VerifyPhoneLoginEvent event,
    Emitter<AuthState> emit,
  ) async {
    emit(const AuthLoading());
    try {
      final user = await _authRepository.verifyPhoneLogin(
        event.phoneNumber,
        event.verificationCode,
        name: event.name,
      );
      _sessionChanges++;
      emit(AuthAuthenticated(user: user));
      await _onUserAuthenticated(user, loginMethod: 'phone');
    } catch (e) {
      AppLogger.logError('AuthBloc._onVerifyPhoneLogin', e);
      emit(AuthError(message: describeError(e)));
    }
  }

  Future<void> _onRegisterWithPhone(
    RegisterWithPhoneEvent event,
    Emitter<AuthState> emit,
  ) async {
    emit(const AuthLoading());
    try {
      await _authRepository.requestPhoneLogin(
        event.phoneNumber,
        turnstileToken: event.turnstileToken,
      );
      emit(
        AuthPhoneCodeSent(
          phoneNumber: event.phoneNumber,
          name: event.name,
          isRegistration: true,
        ),
      );
    } catch (e) {
      AppLogger.logError('AuthBloc._onRegisterWithPhone', e);
      emit(AuthError(message: describeError(e)));
    }
  }

  Future<void> _onLoginWithGoogle(
    LoginWithGoogleEvent event,
    Emitter<AuthState> emit,
  ) async {
    emit(const AuthLoading());
    try {
      final user = await _authRepository.loginWithGoogle(event.idToken);
      _sessionChanges++;
      emit(AuthAuthenticated(user: user));
      await _onUserAuthenticated(user, loginMethod: 'google');
    } catch (e) {
      AppLogger.logError('AuthBloc._onLoginWithGoogle', e);
      emit(AuthError(message: describeError(e)));
    }
  }

  Future<void> _onLoginWithApple(
    LoginWithAppleEvent event,
    Emitter<AuthState> emit,
  ) async {
    emit(const AuthLoading());
    try {
      final user = await _authRepository.loginWithApple(
        event.idToken,
        nonce: event.nonce,
        name: event.name,
      );
      _sessionChanges++;
      emit(AuthAuthenticated(user: user));
      await _onUserAuthenticated(user, loginMethod: 'apple');
    } catch (e) {
      AppLogger.logError('AuthBloc._onLoginWithApple', e);
      emit(AuthError(message: describeError(e)));
    }
  }

  Future<void> _onLoginWithFacebook(
    LoginWithFacebookEvent event,
    Emitter<AuthState> emit,
  ) async {
    emit(const AuthLoading());
    try {
      final user = event.nonce == null
          ? await _authRepository.loginWithFacebook(event.accessToken)
          : await _authRepository.loginWithFacebook(
              event.accessToken,
              nonce: event.nonce,
            );
      _sessionChanges++;
      emit(AuthAuthenticated(user: user));
      await _onUserAuthenticated(user, loginMethod: 'facebook');
    } catch (e) {
      AppLogger.logError('AuthBloc._onLoginWithFacebook', e);
      emit(AuthError(message: describeError(e)));
    }
  }

  /// Reloads the profile in the background. Problems keep the current state;
  /// only an ended session signs the user out.
  Future<void> _onRefreshCurrentUser(
    RefreshCurrentUserEvent event,
    Emitter<AuthState> emit,
  ) async {
    final sessionChanges = _sessionChanges;
    try {
      final user = await _authRepository.getCurrentUser();
      if (sessionChanges != _sessionChanges || user == null) return;
      emit(AuthAuthenticated(user: user));
    } catch (e) {
      AppLogger.logError('AuthBloc._onRefreshCurrentUser', e);
      if (sessionChanges != _sessionChanges) return;
      if (e is ApiException && e.isUnauthorized) await _endLocalSession(emit);
    }
  }

  Future<void> _onClearError(
    ClearErrorEvent event,
    Emitter<AuthState> emit,
  ) async {
    if (state is AuthError) {
      emit(const AuthUnauthenticated());
    }
  }

  Future<void> _onUserAuthenticated(User user, {String? loginMethod}) async {
    final sessionChanges = _sessionChanges;
    try {
      // First: a choice of another user must not count for this one.
      final needsUpload = await ConsentService().bindTo(user);
      if (sessionChanges != _sessionChanges) return;

      AppAnalytics().setUser(id: user.id);
      if (loginMethod != null) {
        AppAnalytics().trackLogin(loginMethod);
      }

      final apiClient = _authRepository.apiClient;
      if (needsUpload) {
        // The server ignores campaign data until it knows the consent.
        await ConsentService().upload(user, apiClient);
        if (sessionChanges != _sessionChanges) return;
      }
      await AttributionService().syncToBackend(apiClient);
    } catch (e) {
      AppLogger.logError('AuthBloc._onUserAuthenticated', e);
    }
    await _initializePushNotifications();
    await _initializeCalls();
  }

  Future<void> _initializePushNotifications() async {
    try {
      if (_pushNotificationService != null) {
        await _pushNotificationService.setApiClient(_authRepository.apiClient);
        AppLogger.logSuccess(
          'AuthBloc._initializePushNotifications',
          message: 'Push notification service connected to API client',
        );
      }
    } catch (e) {
      AppLogger.logError('AuthBloc._initializePushNotifications', e);
    }
  }

  Future<void> _initializeCalls() async {
    try {
      if (_callService != null) {
        await _callService.setApiClient(_authRepository.apiClient);
        await _callService.initialize();
        AppLogger.logSuccess(
          'AuthBloc._initializeCalls',
          message: 'Call service initialized',
        );
      }
    } catch (e) {
      AppLogger.logError('AuthBloc._initializeCalls', e);
    }
  }
}
