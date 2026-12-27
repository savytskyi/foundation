import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_app/models/consent_model.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/session_storage.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// The privacy choice made on this device. No choice means no consent.
///
/// [analytics] and [marketing] are the gates for optional data collection.
class ConsentService extends ChangeNotifier {
  static final ConsentService _singleton = ConsentService._internal();

  @visibleForTesting
  static const storageKey = 'privacy_choice';

  Consent? _choice;

  /// The user who made the choice, or null when nobody was signed in.
  String? _owner;

  /// Whether the account of [_owner] has this choice.
  bool _isSynced = false;
  bool? _availableOverride;
  bool Function()? _toolsAvailable;
  Future<void> Function()? _applyToTools;
  Future<void> _applied = Future.value();
  Future<void> _uploaded = Future.value();

  factory ConsentService() => _singleton;

  ConsentService._internal();

  /// Whether this build has any optional tool. Without one there is nothing to
  /// ask, and nothing is collected.
  bool get isAvailable =>
      _availableOverride ?? _toolsAvailable?.call() ?? false;

  void configureTools({
    required bool Function() isAvailable,
    required Future<void> Function() apply,
  }) {
    _toolsAvailable = isAvailable;
    _applyToTools = apply;
  }

  Consent? get choice => isAvailable ? _choice : null;
  bool get analytics => choice?.analytics ?? false;
  bool get marketing => choice?.marketing ?? false;

  /// The choice for an account that is about to be created. One that belongs to
  /// a user says nothing about the person who signs up now.
  Consent? get choiceForNewAccount => _owner == null ? choice : null;

  @visibleForTesting
  void resetForTests({
    bool? isAvailable,
    Consent? choice,
    String? owner,
    bool isSynced = false,
  }) {
    _availableOverride = isAvailable;
    _choice = choice;
    _owner = owner;
    _isSynced = isSynced;
    _applied = Future.value();
    _uploaded = Future.value();
  }

  /// Loads the choice, then starts what it allows and deletes the rest.
  Future<void> initialize() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final stored = jsonDecode(prefs.getString(storageKey) ?? 'null');
      _choice = Consent.fromJson(stored);
      _owner = stored is Map ? stored['owner'] as String? : null;
      _isSynced = stored is Map && stored['synced'] == true;
    } catch (e) {
      AppLogger.logError('ConsentService.initialize', e);
      _choice = null;
      _owner = null;
    }
    await _apply();
  }

  /// Saves what the user chose. Returns false when the choice applies here but
  /// could not be saved to the account of [user].
  Future<bool> save(
    Consent choice, {
    User? user,
    required ApiClient apiClient,
  }) async {
    final applied = _set(choice, owner: user?.id);
    final uploaded = user == null || await upload(user, apiClient);
    await applied;
    return uploaded;
  }

  /// Settles the choice between this device and the account of the user who
  /// signed in. Returns whether the account has to be updated with [upload].
  Future<bool> bindTo(User user) async {
    if (!isAvailable) return false;
    if (_choice != null && _owner != null && _owner != user.id) {
      // Somebody else made it. Stop everything before this user's choice counts.
      await _set(null);
      if (_choice != null) return false;
    }

    final choice = _choice;
    final account = user.consent;
    if (choice == null) {
      if (account != null) await _set(account, owner: user.id, isSynced: true);
      return false;
    }
    if (account == null) {
      await _set(choice, owner: user.id);
      return true;
    }
    // A choice the account does not know yet can change the account. One that
    // it knew only follows it: another device may have changed it since.
    final agreed = choice.stricter(account);
    final isSynced = _isSynced || agreed == account;
    await _set(agreed, owner: user.id, isSynced: isSynced);
    return !isSynced;
  }

  /// Sends the current choice to the account of [user]. After a failure the
  /// next session start tries again, see [bindTo].
  Future<bool> upload(User user, ApiClient apiClient) {
    // One at a time, so that the latest choice is also the last to arrive.
    final result = _uploaded.then((_) => _upload(user, apiClient));
    _uploaded = result;
    return result;
  }

  Future<bool> _upload(User user, ApiClient apiClient) async {
    try {
      final stored = (await SessionStorage.instance.read())?.user;
      final choice = this.choice;
      final isStale = stored != null && stored.id != user.id;
      if (choice == null || _owner != user.id || isStale) return true;

      await apiClient.put('/api/users/consent', data: choice.toJson());
      if (choice == _choice && _owner == user.id) {
        await _set(choice, owner: user.id, isSynced: true);
      }
      // The cached user is all an offline start has to compare with.
      await SessionStorage.instance.saveUser(
        (stored ?? user).withConsent(choice),
      );
      return true;
    } catch (e) {
      AppLogger.logError('ConsentService.upload', e);
      return false;
    }
  }

  Future<void> _set(
    Consent? choice, {
    String? owner,
    bool isSynced = false,
  }) async {
    // First, so that the gates close at once.
    final isChanged = choice != _choice;
    _choice = choice;
    _owner = owner;
    _isSynced = isSynced;
    notifyListeners();
    final applied = isChanged ? _apply() : _applied;
    try {
      final prefs = await SharedPreferences.getInstance();
      // Reads the fields again: a newer choice may have been made meanwhile.
      final current = _choice;
      if (current == null) {
        await prefs.remove(storageKey);
      } else {
        await prefs.setString(
          storageKey,
          jsonEncode({
            ...current.toJson(),
            'owner': _owner,
            'synced': _isSynced,
          }),
        );
      }
    } catch (e) {
      AppLogger.logError('ConsentService.save', e);
    }
    await applied;
  }

  Future<void> _apply() => _applied = _applied.then((_) async {
    await _applyToTools?.call();
  });
}
