import 'package:flutter/foundation.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/iap/purchase_not_completed.dart';
import 'package:sentry_flutter/sentry_flutter.dart';

class AppLogger {
  static void logError(
    String context,
    dynamic error, [
    StackTrace? stackTrace,
  ]) {
    if (kDebugMode) {
      debugPrint('🚨 [$context] ${error.toString()}');
    }

    // Being offline or typing a wrong password is not a bug.
    if (error is PurchaseNotCompleted ||
        (error is ApiException && !_isServerFault(error))) {
      return;
    }

    Sentry.captureException(
      error,
      stackTrace: stackTrace ?? StackTrace.current,
      withScope: (scope) {
        scope.setTag('app.context', context);
      },
    );
  }

  /// Local failures wrapped by `ApiException.wrap` have status -1.
  static bool _isServerFault(ApiException error) {
    final status = error.statusCode;
    return status != null && (status < 0 || status >= 500);
  }

  static void logDebug(String context, {String message = ""}) {
    if (kDebugMode) {
      debugPrint('📝 [$context] $message');
    }
  }

  static void logSuccess(String context, {String message = ""}) {
    if (kDebugMode) {
      debugPrint('✅ [$context] $message');
    }
  }
}
