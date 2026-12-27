import 'dart:async';
import 'dart:convert';

import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/session_storage.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:http/http.dart' as http;
import 'package:path/path.dart' as path;

/// Outcome of trying to renew the session with the refresh token.
enum SessionRefreshResult {
  /// New tokens are stored.
  refreshed,

  /// The server refused the refresh token, or there is no session.
  rejected,

  /// No authoritative answer (offline, rate limited, server error). The
  /// session must be kept.
  unavailable,
}

/// JSON client for the backend. Every failure is an [ApiException].
class ApiClient {
  /// Endpoints that create a session. A 401 here means wrong credentials, not
  /// an expired session, so it must reach the user unchanged.
  static const _signInPaths = [
    '/api/auth/login',
    '/api/auth/register',
    '/api/auth/google',
    '/api/auth/apple',
    '/api/auth/facebook',
    '/api/auth/phone/request',
    '/api/auth/phone/verify',
    '/api/auth/password-reset',
  ];

  final String baseUrl;
  final http.Client? _httpClient;
  final http.Client Function() _httpClientFactory;
  final Duration _requestTimeout;
  final SessionStorage _sessionStorage;
  Future<SessionRefreshResult> Function()? _refreshSession;
  Future<void> Function(int)? _rejectSession;

  ApiClient({
    required this.baseUrl,
    http.Client? httpClient,
    http.Client Function()? httpClientFactory,
    Duration? requestTimeout,
    SessionStorage? sessionStorage,
  }) : _httpClient = httpClient,
       _httpClientFactory = httpClientFactory ?? http.Client.new,
       _requestTimeout = requestTimeout ?? const Duration(seconds: 20),
       _sessionStorage = sessionStorage ?? SessionStorage.instance;

  void setTokenRefreshCallback(
    Future<SessionRefreshResult> Function() callback,
  ) {
    _refreshSession = callback;
  }

  void setSessionRejectionCallback(Future<void> Function(int) callback) {
    _rejectSession = callback;
  }

  Future<dynamic> get(String endpoint) => _json('GET', endpoint);

  Future<dynamic> post(String endpoint, {Map<String, dynamic>? data}) =>
      _json('POST', endpoint, data);

  Future<dynamic> put(String endpoint, {Map<String, dynamic>? data}) =>
      _json('PUT', endpoint, data);

  Future<dynamic> delete(String endpoint, {Map<String, dynamic>? data}) =>
      _json('DELETE', endpoint, data);

  Future<dynamic> uploadFile(String endpoint, String filePath) {
    return _send('POST', endpoint, (url) async {
      final request = http.MultipartRequest('POST', url);
      request.files.add(
        await http.MultipartFile.fromPath(
          'file',
          filePath,
          filename: path.basename(filePath),
        ),
      );
      return request;
    });
  }

  Future<dynamic> _json(
    String method,
    String endpoint, [
    Map<String, dynamic>? data,
  ]) {
    return _send(method, endpoint, (url) async {
      final request = http.Request(method, url);
      request.headers['Content-Type'] = 'application/json';
      if (data != null) request.body = json.encode(data);
      return request;
    });
  }

  Future<dynamic> _send(
    String method,
    String endpoint,
    Future<http.BaseRequest> Function(Uri url) build,
  ) async {
    try {
      final generation = _sessionStorage.generation;
      final url = Uri.parse('$baseUrl$endpoint');
      final endpointPath = Uri.parse(endpoint).path;
      final isSignIn = _signInPaths.any(
        (route) => endpointPath == route || endpointPath.startsWith('$route/'),
      );
      final session = isSignIn ? null : await _sessionStorage.read();
      final request = await build(url);
      _sessionStorage.check(generation);

      var response = await _perform(request, session?.access);
      _sessionStorage.check(generation);
      if (response.statusCode == 401 && session != null) {
        final renewed = await _renewToken(session, generation);
        if (renewed != null) {
          final retry = await build(url);
          _sessionStorage.check(generation);
          response = await _perform(retry, renewed);
          _sessionStorage.check(generation);
          if (response.statusCode == 401) {
            final reject = _rejectSession;
            if (reject != null) {
              await reject(generation);
            } else {
              await _sessionStorage.clear(generation: generation);
            }
          }
        }
      }
      return _decode(response);
    } catch (e, stackTrace) {
      final error = _asApiException(e);
      AppLogger.logError('ApiClient $method $endpoint', error, stackTrace);
      throw error;
    }
  }

  Future<http.Response> _perform(http.BaseRequest request, String? token) {
    request.headers['Accept'] = 'application/json';
    if (token != null) request.headers['Authorization'] = 'Bearer $token';

    final client = _httpClient ?? _httpClientFactory();
    return client
        .send(request)
        .then(http.Response.fromStream)
        .timeout(_requestTimeout)
        .whenComplete(() {
          if (_httpClient == null) client.close();
        });
  }

  /// Returns a token to retry with after [used] was refused, or null when the
  /// session is over.
  Future<String?> _renewToken(StoredSession used, int generation) async {
    // Another request may have refreshed the session while this one was waiting.
    final current = await _currentToken(generation);
    if (current != used.access) return current;

    final result =
        await _refreshSession?.call() ?? SessionRefreshResult.rejected;
    if (result == SessionRefreshResult.unavailable) {
      throw const ApiException.network();
    }
    if (result == SessionRefreshResult.rejected) return null;
    return _currentToken(generation);
  }

  /// The token of the account that [used] belongs to. Repeating the request for
  /// another account would write one user's data to the other.
  Future<String?> _currentToken(int generation) async {
    final current = await _sessionStorage.read();
    _sessionStorage.check(generation);
    return current?.access;
  }

  dynamic _decode(http.Response response) {
    dynamic body = response.body;
    var isJson = false;
    try {
      body = json.decode(response.body);
      isJson = true;
    } on FormatException {
      // Plain text, empty, or an error page of a proxy.
    }

    final status = response.statusCode;
    if (status >= 200 && status < 300) {
      if (response.body.isEmpty) return null;
      return isJson ? body : throw const ApiException.unexpectedAnswer();
    }

    final error = isJson && body is Map ? body : const {};
    final text = [
      error['error'],
      error['message'],
      error['detail'],
    ].whereType<String>().where((text) => text.isNotEmpty).firstOrNull;
    final code = error['code'];
    throw ApiException(
      text ??
          (status >= 500
              ? 'The server has a problem. Try again later. ($status)'
              : 'API error: $status'),
      statusCode: status,
      code: code is String ? code : null,
      retryAfter: parseRetryAfter(response.headers['retry-after']),
    );
  }

  ApiException _asApiException(Object error) {
    if (error is ApiException) return error;
    // A file that cannot be read is not a connection problem.
    if (error is ArgumentError || error is JsonUnsupportedObjectError) {
      return ApiException(describeError(error), statusCode: -1);
    }
    // Connection errors, time-outs, and secure storage that cannot be read
    // right now. None of them says anything about the session.
    return const ApiException.network();
  }

  void close() {
    _httpClient?.close();
  }
}
