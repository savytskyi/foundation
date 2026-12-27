import 'dart:math';

import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// The `requestId` that keeps a repeated Stripe request from charging twice.
///
/// It belongs to one attempt (same user, item and card) and is stored, so a
/// retry after a timeout or an app restart uses the same one.
class PaymentRequestIds {
  static const _prefix = 'stripe_request:';
  static final Map<String, String> _memory = {};

  static Future<String> forAttempt(List<String> attempt) async {
    final key = _key(attempt);
    try {
      final prefs = await SharedPreferences.getInstance();
      final stored = prefs.getString(key);
      if (stored != null && stored.isNotEmpty) return stored;

      final requestId = _memory[key] ?? createUuid();
      await prefs.setString(key, requestId);
      return requestId;
    } catch (e) {
      AppLogger.logError('PaymentRequestIds.forAttempt', e);
      return _memory[key] ??= createUuid();
    }
  }

  static Future<bool> hasAttempt(List<String> attempt) async {
    final key = _key(attempt);
    try {
      final prefs = await SharedPreferences.getInstance();
      return prefs.getString(key)?.isNotEmpty == true ||
          _memory.containsKey(key);
    } catch (e) {
      AppLogger.logError('PaymentRequestIds.hasAttempt', e);
      return _memory.containsKey(key);
    }
  }

  static Future<void> clear(List<String> attempt) async {
    final key = _key(attempt);
    _memory.remove(key);
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(key);
    } catch (e) {
      AppLogger.logError('PaymentRequestIds.clear', e);
    }
  }

  /// Whether [error] ended the attempt: the card was refused, or the server
  /// will not accept this id again. After anything else, such as a timeout or
  /// another conflict, the customer may already have been charged and the id
  /// must be reused.
  static bool isDefinitive(Object error) =>
      error is ApiException &&
      (error.statusCode == 402 ||
          error.code == 'REQUEST_ENDED' ||
          error.code == 'OFFER_CHANGED');

  static String _key(List<String> attempt) => '$_prefix${attempt.join(':')}';
}

/// Random (version 4) UUID.
String createUuid() {
  final random = Random.secure();
  final bytes = List<int>.generate(16, (_) => random.nextInt(256));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  final hex = bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
  return '${hex.substring(0, 8)}-${hex.substring(8, 12)}-'
      '${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20)}';
}
