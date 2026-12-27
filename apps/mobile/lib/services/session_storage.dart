import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart' show visibleForTesting;
import 'package:flutter_app/config/app_constants.dart' show SharedPrefsKeys;
import 'package:flutter_app/models/user_model.dart' show User;
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// A signed-in session. [user] is only a cache for offline starts.
class StoredSession {
  final String access;
  final String refresh;
  final User? user;

  const StoredSession({required this.access, required this.refresh, this.user});

  Map<String, dynamic> toJson() => {
    'access': access,
    'refresh': refresh,
    if (user != null) 'user': user!.toJson(),
  };

  static StoredSession? fromJson(Object? json) {
    if (json is! Map) return null;
    final access = json['access'];
    final refresh = json['refresh'];
    if (access is! String || refresh is! String) return null;

    User? user;
    if (json['user'] is Map) {
      try {
        user = User.fromJson(Map<String, dynamic>.from(json['user'] as Map));
      } catch (_) {
        // An old cache format must not cost the user their session.
      }
    }
    return StoredSession(access: access, refresh: refresh, user: user);
  }
}

/// Keeps the session in the Keychain (iOS, macOS) or encrypted with a
/// Keystore key (Android).
///
/// Tokens and cached user are one value, so a crash can never leave the tokens
/// of one account next to the profile of another. Writes are serialised, and
/// the conditional writes ([rotateTokens], [saveUser]) make sure a slow
/// response cannot bring back a session that was ended or replaced meanwhile.
class SessionStorage {
  @visibleForTesting
  static const sessionKey = 'session';

  /// Set once this installation has used secure storage. The iOS Keychain
  /// survives uninstalling the app; preferences do not.
  @visibleForTesting
  static const installMarkerKey = 'secure_session_ready';

  /// Shared by the API client and the auth repository, so that their reads and
  /// writes go through one queue.
  static SessionStorage get instance => _instance;
  static SessionStorage _instance = SessionStorage();

  /// The queue below belongs to the fake clock of the test that used it.
  @visibleForTesting
  static void resetForTests() => _instance = SessionStorage();

  final FlutterSecureStorage _secure;
  Future<void> _queue = Future.value();
  int _generation = 0;

  /// Changes when a session is replaced or cleared, including same-user login.
  int get generation => _generation;

  void check(int generation) {
    if (generation != _generation) {
      throw const ApiException('The session has changed.', statusCode: -1);
    }
  }

  SessionStorage({FlutterSecureStorage? secureStorage})
    : _secure =
          secureStorage ??
          const FlutterSecureStorage(
            // Push and VoIP wake-ups run while the device is locked, and the
            // session must not move to another device through a backup.
            iOptions: IOSOptions(
              accessibility: KeychainAccessibility.first_unlock_this_device,
            ),
            mOptions: MacOsOptions(
              accessibility: KeychainAccessibility.first_unlock_this_device,
            ),
          );

  /// Returns the session or null when signed out. Throws when the platform
  /// storage cannot be read, which does not mean "signed out".
  Future<StoredSession?> read() => _synchronized(_read);

  Future<void> save(StoredSession session, {int? generation}) =>
      _synchronized(() async {
        if (generation != null) check(generation);
        await _prepare();
        await _write(session);
        _generation++;
      });

  /// Stores refreshed tokens, unless the session that was refreshed with
  /// [usedRefresh] is no longer the current one.
  Future<bool> rotateTokens({
    required String usedRefresh,
    required String access,
    required String refresh,
    int? generation,
  }) => _synchronized(() async {
    if (generation != null && generation != _generation) return false;
    final current = await _read();
    if (current == null || current.refresh != usedRefresh) return false;
    await _write(
      StoredSession(access: access, refresh: refresh, user: current.user),
    );
    return true;
  });

  /// Updates the cached user of the current session. Ignored when signed out
  /// or when another account signed in since the profile was requested.
  Future<void> saveUser(User user, {int? generation}) =>
      _synchronized(() async {
        if (generation != null && generation != _generation) return;
        final current = await _read();
        if (current == null) return;
        if (current.user != null && current.user!.id != user.id) return;
        await _write(
          StoredSession(
            access: current.access,
            refresh: current.refresh,
            user: user,
          ),
        );
      });

  /// Ends the session. With [ifRefresh], only when it is still that session.
  Future<bool> clear({String? ifRefresh, int? generation}) =>
      _synchronized(() async {
        if (generation != null && generation != _generation) return false;
        if (ifRefresh != null && (await _read())?.refresh != ifRefresh) {
          return false;
        }
        await _removeLegacy(await SharedPreferences.getInstance());
        await _secure.delete(key: sessionKey);
        _generation++;
        return true;
      });

  Future<StoredSession?> _read() async {
    await _prepare();
    final raw = await _secure.read(key: sessionKey);
    if (raw == null) return null;
    try {
      return StoredSession.fromJson(jsonDecode(raw));
    } on FormatException {
      return null;
    }
  }

  Future<void> _write(StoredSession session) =>
      _secure.write(key: sessionKey, value: jsonEncode(session.toJson()));

  /// First use on this installation: drops what a previous installation left in
  /// the Keychain, then moves tokens that older versions kept as plain text.
  Future<void> _prepare() async {
    final prefs = await SharedPreferences.getInstance();
    if (prefs.getBool(installMarkerKey) ?? false) return;

    final access = prefs.getString(SharedPrefsKeys.tokenKey);
    final refresh = prefs.getString(SharedPrefsKeys.refreshTokenKey);
    if (access != null && refresh != null) {
      Object? user;
      try {
        user = jsonDecode(prefs.getString(SharedPrefsKeys.userKey) ?? 'null');
      } on FormatException {
        user = null;
      }
      final session = StoredSession.fromJson({
        'access': access,
        'refresh': refresh,
        'user': user,
      });
      await _write(session!);
    } else {
      await _secure.delete(key: sessionKey);
    }
    // Only after the secure write succeeded.
    await prefs.setBool(installMarkerKey, true);
    await _removeLegacy(prefs);
  }

  Future<void> _removeLegacy(SharedPreferences prefs) async {
    await prefs.remove(SharedPrefsKeys.tokenKey);
    await prefs.remove(SharedPrefsKeys.refreshTokenKey);
    await prefs.remove(SharedPrefsKeys.userKey);
  }

  Future<T> _synchronized<T>(Future<T> Function() action) {
    final result = _queue.then((_) => action());
    _queue = result.then<void>(
      (_) {},
      onError: (Object error) {
        AppLogger.logError('SessionStorage', error);
      },
    );
    return result;
  }
}
