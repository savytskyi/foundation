import 'dart:async';
import 'dart:convert';

import 'package:flutter_app/models/user_model.dart' show User;
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/attribution_service.dart';
import 'package:flutter_app/services/consent_service.dart';
import 'package:flutter_app/services/session_storage.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:http/http.dart';

/// Owns the session: signs in and out, renews tokens, and keeps the stored
/// session in step with what the server says.
class AuthRepository {
  final ApiClient _apiClient;
  final Client? _httpClient;
  final Client Function() _httpClientFactory;
  final Duration _requestTimeout;
  final SessionStorage _sessionStorage;
  final _sessionRejected = StreamController<void>.broadcast();
  ({int generation, Future<SessionRefreshResult> future})? _refreshInProgress;
  Future<void> _revocation = Future.value();

  AuthRepository({
    required ApiClient apiClient,
    Client? httpClient,
    Client Function()? httpClientFactory,
    Duration? requestTimeout,
    SessionStorage? sessionStorage,
  }) : _apiClient = apiClient,
       _httpClient = httpClient,
       _httpClientFactory = httpClientFactory ?? Client.new,
       _requestTimeout = requestTimeout ?? const Duration(seconds: 10),
       _sessionStorage = sessionStorage ?? SessionStorage.instance;

  // Getter for API client
  ApiClient get apiClient => _apiClient;

  /// Fires when the server refused the refresh token of the current session.
  Stream<void> get sessionRejected => _sessionRejected.stream;

  /// Adds the campaign data and the privacy choice to a sign-in request. When
  /// the choice belongs to a user, neither is sent: somebody else may be
  /// signing in now. That user's data is synced after the sign-in.
  Map<String, dynamic> _withAttribution(
    Map<String, dynamic> data, {
    bool mayCreateAccount = true,
  }) {
    final consent = ConsentService().choiceForNewAccount;
    if (consent == null) return data;

    final attribution = AttributionService().syncPayload;
    return {
      ...data,
      if (attribution.isNotEmpty) 'attribution': attribution,
      if (mayCreateAccount) 'consent': consent.toJson(),
    };
  }

  /// The user of the stored session as last seen, without asking the server.
  Future<User?> getCachedUser() async => (await _sessionStorage.read())?.user;

  /// Returns the signed-in user, or null when nobody is signed in.
  ///
  /// Falls back to the cached user while the server cannot be reached. Throws
  /// an [ApiException] with status 401 only when the session is really over.
  Future<User?> getCurrentUser() async {
    final generation = _sessionStorage.generation;
    try {
      final session = await _sessionStorage.read();
      _sessionStorage.check(generation);
      if (session == null) return null;

      try {
        return await _fetchCurrentUser(generation);
      } catch (e) {
        if (e is ApiException && e.isUnauthorized) rethrow;
        _sessionStorage.check(generation);
        AppLogger.logError('Auth.validateUser', e);
        if (session.user != null) return session.user;
        rethrow;
      }
    } catch (e) {
      throw ApiException.wrap('Failed to get current user', e);
    }
  }

  Future<User> _fetchCurrentUser(int generation) async {
    _sessionStorage.check(generation);
    final user = User.fromJson(
      expectMap(await _apiClient.get('/api/users/me/')),
    );
    await _sessionStorage.saveUser(user, generation: generation);
    _sessionStorage.check(generation);
    return user;
  }

  /// Stores the session of a sign-in response and returns its user.
  Future<User> _startSession(dynamic response, int generation) async {
    final access = response is Map ? response['access'] : null;
    final refresh = response is Map ? response['refresh'] : null;
    final user = response is Map ? response['user'] : null;
    if (access is! String || refresh is! String || user is! Map) {
      throw const ApiException(
        'The server sent an invalid sign-in response',
        statusCode: -1,
      );
    }

    final parsedUser = User.fromJson(Map<String, dynamic>.from(user));
    await _sessionStorage.save(
      StoredSession(access: access, refresh: refresh, user: parsedUser),
      generation: generation,
    );
    return parsedUser;
  }

  // Login with email and password
  Future<User> login(String email, String password) async {
    try {
      await _revocation;
      final generation = _sessionStorage.generation;
      final response = await _apiClient.post(
        '/api/auth/login/',
        data: _withAttribution({
          'email': email,
          'password': password,
        }, mayCreateAccount: false),
      );

      return await _startSession(response, generation);
    } catch (e) {
      AppLogger.logError('Auth.login', e);
      throw ApiException.wrap('Login failed', e);
    }
  }

  // Register new user
  Future<User> register({
    required String name,
    required String email,
    required String password,
  }) async {
    try {
      await _revocation;
      final generation = _sessionStorage.generation;
      final response = await _apiClient.post(
        '/api/auth/register/',
        data: _withAttribution({
          'email': email,
          'password': password,
          'name': name,
        }),
      );

      return await _startSession(response, generation);
    } catch (e) {
      AppLogger.logError('Auth.register', e);
      throw ApiException.wrap('Registration failed', e);
    }
  }

  /// Renews the session. Concurrent callers share one request, because a
  /// refresh token can be used only once.
  Future<SessionRefreshResult> refreshSession() {
    final generation = _sessionStorage.generation;
    final active = _refreshInProgress;
    if (active != null && active.generation == generation) return active.future;
    final future = _refreshSession(generation).whenComplete(() {
      if (_refreshInProgress?.generation == generation) {
        _refreshInProgress = null;
      }
    });
    _refreshInProgress = (generation: generation, future: future);
    return future;
  }

  Future<void> rejectSession(int generation, {String? ifRefresh}) async {
    if (await _sessionStorage.clear(
          generation: generation,
          ifRefresh: ifRefresh,
        ) &&
        _sessionStorage.generation == generation + 1) {
      _sessionRejected.add(null);
    }
  }

  Future<SessionRefreshResult> _refreshSession(int generation) async {
    try {
      final session = await _sessionStorage.read();
      if (session == null || _sessionStorage.generation != generation) {
        return SessionRefreshResult.rejected;
      }

      // Direct call: ApiClient would try to refresh again on a 401.
      final response = await _postDirectly('/api/auth/refresh/', {
        'refreshToken': session.refresh,
      });

      final status = response.statusCode;
      if (status >= 200 && status < 300) {
        final data = expectMap(jsonDecode(response.body));
        final stored = await _sessionStorage.rotateTokens(
          usedRefresh: session.refresh,
          generation: generation,
          access: data['access'] as String,
          refresh: data['refresh'] as String,
        );
        return stored
            ? SessionRefreshResult.refreshed
            : SessionRefreshResult.rejected;
      }

      if (status == 400 || status == 401) {
        await rejectSession(generation, ifRefresh: session.refresh);
        return SessionRefreshResult.rejected;
      }
      return SessionRefreshResult.unavailable;
    } catch (e) {
      AppLogger.logError('Auth.refreshSession', e);
      return SessionRefreshResult.unavailable;
    }
  }

  Future<Response> _postDirectly(
    String endpoint,
    Map<String, dynamic> data, {
    String? accessToken,
  }) async {
    final client = _httpClient ?? _httpClientFactory();
    try {
      return await client
          .post(
            Uri.parse('${_apiClient.baseUrl}$endpoint'),
            headers: {
              'Content-Type': 'application/json',
              if (accessToken != null) 'Authorization': 'Bearer $accessToken',
            },
            body: jsonEncode(data),
          )
          .timeout(_requestTimeout);
    } finally {
      if (_httpClient == null) client.close();
    }
  }

  /// Ends the session on this device first, then on the server. Being offline
  /// must not keep anybody signed in.
  Future<void> logout() async {
    final previous = _revocation;
    final revoking = Completer<void>();
    _revocation = revoking.future;
    final generation = _sessionStorage.generation;
    StoredSession? session;
    try {
      session = await _sessionStorage.read();
      if (!await _sessionStorage.clear(generation: generation)) {
        await previous;
        revoking.complete();
        return;
      }
    } catch (e) {
      AppLogger.logError('Auth.logout', e);
    }
    // Let the UI finish signing out while the network request completes.
    // A subsequent sign-in waits so a delayed logout cannot revoke its tokens.
    unawaited(_revokeAfter(previous, session).whenComplete(revoking.complete));
  }

  Future<void> _revokeAfter(
    Future<void> previous,
    StoredSession? session,
  ) async {
    await previous;
    if (session == null) return;
    try {
      await _postDirectly('/api/auth/logout/', {
        'refreshToken': session.refresh,
      }, accessToken: session.access);
    } catch (e) {
      AppLogger.logError('Auth.logout', e);
    }
  }

  Future<void> clearLocalSession() async {
    try {
      await _sessionStorage.clear();
    } catch (e) {
      AppLogger.logError('Auth.clearLocalSession', e);
    }
  }

  // Request password reset
  Future<void> forgotPassword(String email) async {
    try {
      await _apiClient.post(
        '/api/auth/password-reset/',
        data: {'email': email},
      );
    } catch (e) {
      AppLogger.logError('AuthRepository.forgotPassword', e);
      throw ApiException.wrap('Password reset request failed', e);
    }
  }

  // Confirm password reset
  Future<void> confirmPasswordReset({
    required String uid,
    required String token,
    required String newPassword,
  }) async {
    try {
      final encodedUid = Uri.encodeComponent(uid);
      final encodedToken = Uri.encodeComponent(token);
      await _apiClient.post(
        '/api/auth/password-reset/confirm/$encodedUid/$encodedToken',
        data: {'password': newPassword},
      );
      await clearLocalSession();
    } catch (e) {
      AppLogger.logError('AuthRepository.confirmPasswordReset', e);
      throw ApiException.wrap('Password reset confirmation failed', e);
    }
  }

  Future<void> requestPhoneLogin(
    String phoneNumber, {
    required String turnstileToken,
  }) async {
    try {
      final response = await _apiClient.post(
        '/api/auth/phone/request/',
        data: {'phoneNumber': phoneNumber, 'turnstileToken': turnstileToken},
      );
      return response;
    } catch (e) {
      AppLogger.logError('AuthRepository.requestPhoneLogin', e);
      throw ApiException.wrap('Phone login request failed', e);
    }
  }

  Future<User> verifyPhoneLogin(
    String phoneNumber,
    String verificationCode, {
    String? name,
  }) async {
    try {
      await _revocation;
      final generation = _sessionStorage.generation;
      final trimmedName = name?.trim();
      final response = await _apiClient.post(
        '/api/auth/phone/verify/',
        data: _withAttribution({
          'phoneNumber': phoneNumber,
          'verificationCode': verificationCode,
          if (trimmedName != null && trimmedName.isNotEmpty)
            'name': trimmedName,
        }),
      );

      return await _startSession(response, generation);
    } catch (e) {
      AppLogger.logError('AuthRepository.verifyPhoneLogin', e);
      throw ApiException.wrap('Phone verification failed', e);
    }
  }

  // Google authentication
  Future<User> loginWithGoogle(String idToken) async {
    try {
      await _revocation;
      final generation = _sessionStorage.generation;
      final response = await _apiClient.post(
        '/api/auth/google/',
        data: _withAttribution({'authToken': idToken}),
      );

      return await _startSession(response, generation);
    } catch (e) {
      AppLogger.logError('Auth.googleLogin', e);
      throw ApiException.wrap('Google login failed', e);
    }
  }

  // Apple authentication
  Future<User> loginWithApple(
    String idToken, {
    required String nonce,
    String? name,
  }) async {
    try {
      await _revocation;
      final generation = _sessionStorage.generation;
      final data = <String, dynamic>{'authToken': idToken, 'nonce': nonce};

      // Add name if provided (usually only on first login)
      if (name != null && name.isNotEmpty) {
        data['name'] = name;
      }

      final response = await _apiClient.post(
        '/api/auth/apple/',
        data: _withAttribution(data),
      );

      return await _startSession(response, generation);
    } catch (e) {
      AppLogger.logError('Auth.appleLogin', e);
      throw ApiException.wrap('Apple login failed', e);
    }
  }

  // Facebook authentication
  Future<User> loginWithFacebook(String accessToken, {String? nonce}) async {
    try {
      await _revocation;
      final generation = _sessionStorage.generation;
      final response = await _apiClient.post(
        '/api/auth/facebook/',
        data: _withAttribution({
          'authToken': accessToken,
          if (nonce != null) 'nonce': nonce,
        }),
      );

      return await _startSession(response, generation);
    } catch (e) {
      AppLogger.logError('Auth.facebookLogin', e);
      throw ApiException.wrap('Facebook login failed', e);
    }
  }

  Future<bool> verifyEmailFromToken(String token) async {
    final generation = _sessionStorage.generation;
    try {
      final encodedToken = Uri.encodeQueryComponent(token);
      final response = expectMap(
        await _apiClient.get('/api/auth/verify-email?token=$encodedToken'),
      );

      if (response['success'] == true) {
        if (response['user'] != null) {
          await _sessionStorage.saveUser(
            User.fromJson(response['user']),
            generation: generation,
          );
          _sessionStorage.check(generation);
        }
        return true;
      }

      return false;
    } catch (e) {
      AppLogger.logError('Auth.verifyEmail', e);
      throw ApiException.wrap('Email verification failed', e);
    }
  }

  // Resend verification email
  Future<void> resendVerificationEmail() async {
    try {
      await _apiClient.post('/api/auth/resend-verification');
    } catch (e) {
      AppLogger.logError('Auth.resendVerification', e);
      throw ApiException.wrap('Failed to resend verification email', e);
    }
  }

  // Check email verification status
  Future<Map<String, dynamic>> checkEmailVerificationStatus() async {
    try {
      final response = await _apiClient.get(
        '/api/auth/email-verification-status',
      );
      return response;
    } catch (e) {
      AppLogger.logError('Auth.checkEmailStatus', e);
      throw ApiException.wrap('Failed to check status', e);
    }
  }

  /// Updates the profile. A changed e-mail only takes effect after the link
  /// sent to the new address is opened. Changing it needs [password] when the
  /// account has one.
  Future<User> updateProfile({
    required String userId,
    String? name,
    String? email,
    String? password,
    String? bio,
    DateTime? birthdate,
  }) async {
    final generation = _sessionStorage.generation;
    try {
      final session = await _sessionStorage.read();
      _sessionStorage.check(generation);
      if (session?.user != null && session!.user!.id != userId) {
        throw const ApiException('The session has changed.', statusCode: -1);
      }
      // First, because it can be refused: nothing is half-saved then.
      final newEmail = email?.trim() ?? '';
      if (newEmail.isNotEmpty) {
        final current = session?.user?.email;
        if (current?.toLowerCase() != newEmail.toLowerCase()) {
          await _apiClient.post(
            '/api/settings/email/request-update',
            data: {
              'newEmail': newEmail,
              if (password != null && password.isNotEmpty) 'password': password,
            },
          );
        }
      }

      final data = <String, dynamic>{
        if (name != null) 'name': name,
        if (bio != null) 'bio': bio,
        // A calendar date: sent as UTC so no time zone can shift the day.
        if (birthdate != null)
          'birthdate': DateTime.utc(
            birthdate.year,
            birthdate.month,
            birthdate.day,
          ).toIso8601String(),
      };
      if (data.isNotEmpty) {
        _sessionStorage.check(generation);
        await _apiClient.put('/api/settings/profile', data: data);
      }

      return await _fetchCurrentUser(generation);
    } catch (e) {
      AppLogger.logError('Auth.updateProfile', e);
      throw ApiException.wrap('Profile update failed', e);
    }
  }

  // Upload profile image
  Future<User> uploadProfileImage({
    required String userId,
    required String imageBase64,
  }) async {
    final generation = _sessionStorage.generation;
    try {
      final normalizedImageBase64 = imageBase64.trim();
      if (normalizedImageBase64.isEmpty) {
        throw Exception('No profile image data provided');
      }

      await _apiClient.post(
        '/api/users/profile/photo',
        data: {'imageBase64': normalizedImageBase64},
      );

      return await _fetchCurrentUser(generation);
    } catch (e) {
      AppLogger.logError('Auth.uploadProfileImage', e);
      throw ApiException.wrap('Profile image upload failed', e);
    }
  }

  /// Deletes the account and returns the stores (`APPLE`, `GOOGLE`) where a
  /// subscription is still being billed. Only the user can cancel those.
  Future<List<String>> deleteAccount(String userId, {String? password}) async {
    final generation = _sessionStorage.generation;
    try {
      final response = await _apiClient.delete(
        '/api/settings/account',
        data: {
          if (password != null && password.isNotEmpty) 'password': password,
        },
      );
      await _sessionStorage.clear(generation: generation);

      final stores = response is Map
          ? response['activeStoreSubscriptions']
          : null;
      return stores is List ? stores.whereType<String>().toList() : const [];
    } catch (e) {
      AppLogger.logError('Auth.deleteAccount', e);
      throw ApiException.wrap('Account deletion failed', e);
    }
  }

  void close() {
    _httpClient?.close();
    _sessionRejected.close();
  }
}
