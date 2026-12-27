import 'dart:convert';

import 'package:flutter_app/config/app_constants.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/services/session_storage.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  final user = User(id: '1', name: 'Ada', email: 'ada@example.com');
  final session = StoredSession(access: 'a1', refresh: 'r1', user: user);
  late SessionStorage storage;

  setUp(() => storage = SessionStorage());

  Future<String?> rawValue() =>
      const FlutterSecureStorage().read(key: SessionStorage.sessionKey);

  test('survives a restart of the app', () async {
    await storage.save(session);

    final restored = await SessionStorage().read();

    expect(restored?.access, 'a1');
    expect(restored?.refresh, 'r1');
    expect(restored?.user?.name, 'Ada');
  });

  test('moves plain-text tokens of older versions once', () async {
    SharedPreferences.setMockInitialValues({
      SharedPrefsKeys.tokenKey: 'old-access',
      SharedPrefsKeys.refreshTokenKey: 'old-refresh',
      SharedPrefsKeys.userKey: jsonEncode(user.toJson()),
    });

    final migrated = await storage.read();

    expect(migrated?.access, 'old-access');
    expect(migrated?.refresh, 'old-refresh');
    expect(migrated?.user?.id, '1');
    final prefs = await SharedPreferences.getInstance();
    expect(prefs.getKeys(), {SessionStorage.installMarkerKey});
    expect(await rawValue(), contains('old-refresh'));
  });

  test('a damaged cached user does not cost the session', () async {
    SharedPreferences.setMockInitialValues({
      SharedPrefsKeys.tokenKey: 'old-access',
      SharedPrefsKeys.refreshTokenKey: 'old-refresh',
      SharedPrefsKeys.userKey: '{broken',
    });

    final migrated = await storage.read();

    expect(migrated?.refresh, 'old-refresh');
    expect(migrated?.user, isNull);
  });

  test('ignores a Keychain entry left by an earlier installation', () async {
    FlutterSecureStorage.setMockInitialValues({
      SessionStorage.sessionKey: jsonEncode(session.toJson()),
    });

    expect(await storage.read(), isNull);
    expect(await rawValue(), isNull);
  });

  test('an unreadable entry means signed out, not a crash', () async {
    await storage.save(session);
    await const FlutterSecureStorage().write(
      key: SessionStorage.sessionKey,
      value: 'not json',
    );

    expect(await storage.read(), isNull);
  });

  test('rotates tokens only for the session that was refreshed', () async {
    await storage.save(session);

    expect(
      await storage.rotateTokens(
        usedRefresh: 'other',
        access: 'x',
        refresh: 'y',
      ),
      isFalse,
    );
    expect(
      await storage.rotateTokens(
        usedRefresh: 'r1',
        access: 'a2',
        refresh: 'r2',
      ),
      isTrue,
    );

    final current = await storage.read();
    expect(current?.access, 'a2');
    expect(current?.refresh, 'r2');
    expect(current?.user?.id, '1');
  });

  test('never stores a profile of another account', () async {
    await storage.save(session);

    await storage.saveUser(User(id: '2', name: 'Other'));

    expect((await storage.read())?.user?.id, '1');
  });

  test('does not create a session from a profile', () async {
    await storage.saveUser(user);

    expect(await storage.read(), isNull);
  });

  test('conditional clear keeps a newer session', () async {
    await storage.save(session);

    expect(await storage.clear(ifRefresh: 'older'), isFalse);
    expect(await storage.read(), isNotNull);
    expect(await storage.clear(ifRefresh: 'r1'), isTrue);
    expect(await storage.read(), isNull);
  });
}
