import 'dart:async';

/// An API request that did not succeed.
///
/// Decide what to do from [statusCode] and [code], never from [message]: the
/// text is written for people and can change on the server.
class ApiException implements Exception {
  /// Text that can be shown to the user.
  final String message;

  /// HTTP status, or null when no answer was received.
  final int? statusCode;

  /// Machine-readable code sent by the server, such as `PASSWORD_REQUIRED`.
  final String? code;

  /// How long the server asked us to wait before trying again.
  final Duration? retryAfter;

  const ApiException(
    this.message, {
    this.statusCode,
    this.code,
    this.retryAfter,
  });

  const ApiException.network()
    : this('Could not reach the server. Check your connection and try again.');

  /// A successful answer that is not what the API sends: the login page of a
  /// public Wi-Fi, a proxy, or a server of another version.
  const ApiException.unexpectedAnswer()
    : this('The server sent an unexpected answer. Try again later.');

  /// Adds [context] to [error] without losing its status and code.
  factory ApiException.wrap(String context, Object error) {
    if (error is ApiException) {
      return ApiException(
        '$context: ${error.message}',
        statusCode: error.statusCode,
        code: error.code,
        retryAfter: error.retryAfter,
      );
    }
    // -1 marks a local failure, which is neither a server answer nor an outage.
    return ApiException('$context: ${describeError(error)}', statusCode: -1);
  }

  bool get isUnauthorized => statusCode == 401;

  /// The outcome is unknown or the server is busy: the same request can be
  /// repeated later, and nothing may be concluded about the session.
  bool get isTemporary {
    final status = statusCode;
    return status == null || status == 408 || status == 429 || status >= 500;
  }

  @override
  String toString() => message;
}

/// User-facing text of [error], without Dart's `Exception: ` prefix.
String describeError(Object error) {
  if (error is TimeoutException) {
    return const ApiException.network().message;
  }
  // Thrown while reading an answer. The details are for the log.
  if (error is TypeError || error is FormatException) {
    return const ApiException.unexpectedAnswer().message;
  }
  return error.toString().replaceFirst(RegExp(r'^(Exception|Bad state): '), '');
}

/// [response] as a list. Anything else is an error and not an empty list: "you
/// have no subscriptions" must never be shown for an answer nobody understood.
List<dynamic> expectList(dynamic response) =>
    response is List ? response : throw const ApiException.unexpectedAnswer();

/// [response] as a JSON object. See [expectList].
Map<String, dynamic> expectMap(dynamic response) => response is Map
    ? Map<String, dynamic>.from(response)
    : throw const ApiException.unexpectedAnswer();

/// Parses `Retry-After` given as a number of seconds, the form our API sends.
Duration? parseRetryAfter(String? value) {
  final seconds = int.tryParse(value?.trim() ?? '');
  return seconds == null || seconds < 0 ? null : Duration(seconds: seconds);
}
