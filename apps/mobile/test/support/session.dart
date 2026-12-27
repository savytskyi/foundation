import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/services/session_storage.dart';

/// Stores a session, as after a sign-in.
Future<void> storeSession({
  String access = 'access_token',
  String refresh = 'refresh_token',
  User? user,
}) => SessionStorage.instance.save(
  StoredSession(access: access, refresh: refresh, user: user),
);

Future<StoredSession?> storedSession() => SessionStorage.instance.read();
