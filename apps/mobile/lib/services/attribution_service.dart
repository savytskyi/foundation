import 'dart:convert';
import 'dart:math';

import 'package:flutter/foundation.dart' show visibleForTesting;
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/appsflyer_bridge.dart' as appsflyer_bridge;
import 'package:flutter_app/services/consent_service.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Where the user came from. Stores and returns only what the privacy choice
/// allows: marketing covers ad-click and AppsFlyer ids, analytics the rest.
class AttributionService {
  static final AttributionService _singleton = AttributionService._internal();
  static const String _storageKey = 'attribution_state';

  /// Written by older versions, which did not ask for consent.
  static const String _sessionStorageKey = 'attribution_session_id';
  static final _marketingKeys = RegExp(
    r'gclid|fbclid|msclkid|^appsflyer',
    caseSensitive: false,
  );
  static const List<String> _campaignKeys = [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'utm_term',
    'gclid',
    'fbclid',
    'msclkid',
  ];

  Map<String, dynamic> _state = {};
  bool _isLoaded = false;

  /// The link that opened the app. Only in memory until the user agrees.
  Uri? _lastUri;

  factory AttributionService() {
    return _singleton;
  }

  AttributionService._internal();

  /// Brings storage and AppsFlyer in line with the current privacy choice.
  Future<void> applyConsent() async {
    final consent = ConsentService();
    _lastUri ??= Uri.base;
    if (consent.analytics || consent.marketing) {
      if (!_isLoaded) await _loadState();
      _isLoaded = true;
      await captureUri(_lastUri!);
    } else {
      _state = {};
      await _save();
    }

    if (consent.marketing) {
      await appsflyer_bridge.initializeAppsflyer(
        onConversionData: captureAppsflyerConversionData,
        onDeepLinkData: captureAppsflyerDeepLinkData,
        onAppsflyerId: _captureAppsflyerId,
      );
    } else {
      appsflyer_bridge.stopAppsflyer();
    }
  }

  /// Forgets everything, so that the next user is not linked to this one.
  Future<void> startOver() async {
    _state = {};
    _isLoaded = true;
    await captureUri(_lastUri = Uri(path: '/'));
    await _save();
  }

  @visibleForTesting
  Future<void> resetForTesting() async {
    _state = {};
    _isLoaded = false;
    _lastUri = null;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_storageKey);
    await prefs.remove(_sessionStorageKey);
  }

  bool _isAllowed(String key) => _marketingKeys.hasMatch(key)
      ? ConsentService().marketing
      : ConsentService().analytics;

  Map<String, dynamic> _allowed(Map<String, dynamic> state) => {
    for (final entry in state.entries)
      if (entry.value != null && _isAllowed(entry.key)) entry.key: entry.value,
  };

  Map<String, Object> get analyticsProperties {
    final currentGclid = _readString('latestGclid') ?? _readString('gclid');
    final currentFbclid = _readString('latestFbclid') ?? _readString('fbclid');
    final currentMsclkid =
        _readString('latestMsclkid') ?? _readString('msclkid');
    final currentUtmSource =
        _readString('latestUtmSource') ?? _readString('utmSource');
    final currentUtmMedium =
        _readString('latestUtmMedium') ?? _readString('utmMedium');
    final currentUtmCampaign =
        _readString('latestUtmCampaign') ?? _readString('utmCampaign');
    final currentUtmContent =
        _readString('latestUtmContent') ?? _readString('utmContent');
    final currentUtmTerm =
        _readString('latestUtmTerm') ?? _readString('utmTerm');

    return Map<String, Object>.fromEntries(
      _compactMap({
        'anonymous_id': _readString('anonymousId'),
        'session_id': _readString('sessionId'),
        'landing_path': _readString('landingPath'),
        '\$initial_landing_path': _readString('landingPath'),
        'latest_landing_path':
            _readString('latestLandingPath') ?? _readString('landingPath'),
        'gclid': currentGclid,
        'latest_gclid': currentGclid,
        'initial_gclid': _readString('gclid'),
        'fbclid': currentFbclid,
        'latest_fbclid': currentFbclid,
        'initial_fbclid': _readString('fbclid'),
        'msclkid': currentMsclkid,
        'latest_msclkid': currentMsclkid,
        'initial_msclkid': _readString('msclkid'),
        'utm_source': currentUtmSource,
        'latest_utm_source': currentUtmSource,
        'initial_utm_source': _readString('utmSource'),
        'utm_medium': currentUtmMedium,
        'latest_utm_medium': currentUtmMedium,
        'initial_utm_medium': _readString('utmMedium'),
        'utm_campaign': currentUtmCampaign,
        'latest_utm_campaign': currentUtmCampaign,
        'initial_utm_campaign': _readString('utmCampaign'),
        'utm_content': currentUtmContent,
        'latest_utm_content': currentUtmContent,
        'initial_utm_content': _readString('utmContent'),
        'utm_term': currentUtmTerm,
        'latest_utm_term': currentUtmTerm,
        'initial_utm_term': _readString('utmTerm'),
        'appsflyer_id': _readString('appsflyerId'),
        'appsflyer_media_source': _readString('appsflyerMediaSource'),
        'appsflyer_campaign': _readString('appsflyerCampaign'),
      }).entries.map((entry) => MapEntry(entry.key, entry.value as Object)),
    );
  }

  Map<String, dynamic> get syncPayload {
    final currentGclid = _readString('latestGclid') ?? _readString('gclid');
    final currentFbclid = _readString('latestFbclid') ?? _readString('fbclid');
    final currentMsclkid =
        _readString('latestMsclkid') ?? _readString('msclkid');
    final currentUtmSource =
        _readString('latestUtmSource') ?? _readString('utmSource');
    final currentUtmMedium =
        _readString('latestUtmMedium') ?? _readString('utmMedium');
    final currentUtmCampaign =
        _readString('latestUtmCampaign') ?? _readString('utmCampaign');
    final currentUtmContent =
        _readString('latestUtmContent') ?? _readString('utmContent');
    final currentUtmTerm =
        _readString('latestUtmTerm') ?? _readString('utmTerm');

    return _compactMap({
      ..._allowed(_state),
      'gclid': currentGclid,
      'latestGclid': currentGclid,
      'initialGclid': _readString('gclid'),
      'fbclid': currentFbclid,
      'latestFbclid': currentFbclid,
      'initialFbclid': _readString('fbclid'),
      'msclkid': currentMsclkid,
      'latestMsclkid': currentMsclkid,
      'initialMsclkid': _readString('msclkid'),
      'utmSource': currentUtmSource,
      'latestUtmSource': currentUtmSource,
      'initialUtmSource': _readString('utmSource'),
      'utmMedium': currentUtmMedium,
      'latestUtmMedium': currentUtmMedium,
      'initialUtmMedium': _readString('utmMedium'),
      'utmCampaign': currentUtmCampaign,
      'latestUtmCampaign': currentUtmCampaign,
      'initialUtmCampaign': _readString('utmCampaign'),
      'utmContent': currentUtmContent,
      'latestUtmContent': currentUtmContent,
      'initialUtmContent': _readString('utmContent'),
      'utmTerm': currentUtmTerm,
      'latestUtmTerm': currentUtmTerm,
      'initialUtmTerm': _readString('utmTerm'),
    });
  }

  Future<void> syncToBackend(ApiClient apiClient) async {
    final payload = syncPayload;
    if (payload.isEmpty) {
      return;
    }

    try {
      await apiClient.post(
        '/api/users/attribution/',
        data: {'attribution': payload},
      );
    } catch (e) {
      AppLogger.logError('AttributionService.syncToBackend', e);
    }
  }

  Future<void> captureUri(Uri uri) async {
    final hasCampaignData = _campaignKeys.any(
      (key) => _trim(uri.queryParameters[key]) != null,
    );
    if (hasCampaignData || _lastUri == null) _lastUri = uri;
    if (!ConsentService().analytics && !ConsentService().marketing) return;

    final now = DateTime.now().toIso8601String();
    final forwardedLandingPath = _forwardedPath(uri, 'landing_path');
    final snapshot = <String, String?>{
      'landingPath': forwardedLandingPath ?? _landingPath(uri),
      'latestLandingPath': _forwardedPath(uri, 'latest_landing_path'),
      'utmSource': _trim(uri.queryParameters['utm_source']),
      'utmMedium': _trim(uri.queryParameters['utm_medium']),
      'utmCampaign': _trim(uri.queryParameters['utm_campaign']),
      'utmContent': _trim(uri.queryParameters['utm_content']),
      'utmTerm': _trim(uri.queryParameters['utm_term']),
      'latestUtmSource': _trim(uri.queryParameters['latest_utm_source']),
      'latestUtmMedium': _trim(uri.queryParameters['latest_utm_medium']),
      'latestUtmCampaign': _trim(uri.queryParameters['latest_utm_campaign']),
      'latestUtmContent': _trim(uri.queryParameters['latest_utm_content']),
      'latestUtmTerm': _trim(uri.queryParameters['latest_utm_term']),
      'gclid': _trim(uri.queryParameters['gclid']),
      'latestGclid': _trim(uri.queryParameters['latest_gclid']),
      'fbclid': _trim(uri.queryParameters['fbclid']),
      'latestFbclid': _trim(uri.queryParameters['latest_fbclid']),
      'msclkid': _trim(uri.queryParameters['msclkid']),
      'latestMsclkid': _trim(uri.queryParameters['latest_msclkid']),
    };

    final nextState = <String, dynamic>{
      ..._state,
      'anonymousId': _readString('anonymousId') ?? _createId(),
      'sessionId': _readString('sessionId') ?? _createId(),
      'platform': PlatformHelper.platform,
      'capturedAt': _readString('capturedAt') ?? now,
      'updatedAt': now,
      'landingPath': _readString('landingPath') ?? snapshot['landingPath'],
      'utmSource': _readString('utmSource') ?? snapshot['utmSource'],
      'utmMedium': _readString('utmMedium') ?? snapshot['utmMedium'],
      'utmCampaign': _readString('utmCampaign') ?? snapshot['utmCampaign'],
      'utmContent': _readString('utmContent') ?? snapshot['utmContent'],
      'utmTerm': _readString('utmTerm') ?? snapshot['utmTerm'],
      'gclid': _readString('gclid') ?? snapshot['gclid'],
      'fbclid': _readString('fbclid') ?? snapshot['fbclid'],
      'msclkid': _readString('msclkid') ?? snapshot['msclkid'],
    };

    if (hasCampaignData) {
      nextState['latestLandingPath'] =
          snapshot['latestLandingPath'] ?? snapshot['landingPath'];
      nextState['latestUtmSource'] =
          snapshot['latestUtmSource'] ?? snapshot['utmSource'];
      nextState['latestUtmMedium'] =
          snapshot['latestUtmMedium'] ?? snapshot['utmMedium'];
      nextState['latestUtmCampaign'] =
          snapshot['latestUtmCampaign'] ?? snapshot['utmCampaign'];
      nextState['latestUtmContent'] =
          snapshot['latestUtmContent'] ?? snapshot['utmContent'];
      nextState['latestUtmTerm'] =
          snapshot['latestUtmTerm'] ?? snapshot['utmTerm'];
      nextState['latestGclid'] = snapshot['latestGclid'] ?? snapshot['gclid'];
      nextState['latestFbclid'] =
          snapshot['latestFbclid'] ?? snapshot['fbclid'];
      nextState['latestMsclkid'] =
          snapshot['latestMsclkid'] ?? snapshot['msclkid'];
    }

    _state = _allowed(nextState);
    await _save();
  }

  /// The path only. A query repeats campaign and click ids, can hold anything
  /// else, and links from e-mails carry one-time tokens.
  String _landingPath(Uri uri) {
    if (RegExp(r'reset-password|verify-email').hasMatch(uri.toString())) {
      return uri.toString().contains('reset-password')
          ? '/auth/reset-password'
          : '/auth/verify-email';
    }
    return uri.path;
  }

  String? _forwardedPath(Uri uri, String parameter) {
    final path = _trim(uri.queryParameters[parameter]);
    final parsed = path == null ? null : Uri.tryParse(path);
    return parsed == null ? null : _landingPath(parsed);
  }

  Future<void> captureAppsflyerConversionData(
    Map<String, dynamic> payload,
  ) async {
    final normalizedPayload = _sanitizeDynamicMap(payload);
    final appsflyerPayload = _extractPayload(normalizedPayload);
    final gclid = _findStringValue(appsflyerPayload, const [
      'gclid',
      'google_click_id',
      'clickid',
    ]);

    await _mergeState({
      'appsflyerStatus': _findStringValue(appsflyerPayload, const [
        'af_status',
      ]),
      'appsflyerMediaSource': _findStringValue(appsflyerPayload, const [
        'media_source',
      ]),
      'appsflyerCampaign': _findStringValue(appsflyerPayload, const [
        'campaign',
      ]),
      'appsflyerConversionData': appsflyerPayload,
      if (_readString('gclid') == null) 'gclid': gclid,
      if (gclid != null) 'latestGclid': gclid,
    });
  }

  Future<void> captureAppsflyerDeepLinkData(
    Map<String, dynamic> payload,
  ) async {
    final normalizedPayload = _sanitizeDynamicMap(payload);
    final deepLinkPayload = _extractPayload(normalizedPayload);
    final gclid = _findStringValue(deepLinkPayload, const [
      'gclid',
      'google_click_id',
      'clickid',
    ]);

    await _mergeState({
      'appsflyerDeepLinkData': normalizedPayload,
      if (_readString('gclid') == null) 'gclid': gclid,
      if (gclid != null) 'latestGclid': gclid,
    });
  }

  Future<void> logAppsflyerEvent(
    String eventName,
    Map<String, Object?> properties,
  ) async {
    if (!ConsentService().marketing) return;
    await appsflyer_bridge.logAppsflyerEvent(eventName, properties);
  }

  Future<void> _captureAppsflyerId(String id) async {
    await _mergeState({'appsflyerId': _trim(id)});
  }

  Future<void> _loadState() async {
    final prefs = await SharedPreferences.getInstance();
    final rawValue = prefs.getString(_storageKey);
    if (rawValue == null || rawValue.trim().isEmpty) {
      _state = {};
      return;
    }

    try {
      final decoded = jsonDecode(rawValue);
      final nextState = decoded is Map<String, dynamic>
          ? decoded
          : <String, dynamic>{};
      _state = _sanitizeDynamicMap(nextState);
    } catch (e) {
      AppLogger.logError('AttributionService._loadState', e);
      _state = {};
    }
  }

  Future<void> _mergeState(Map<String, dynamic> updates) async {
    if (updates.isEmpty) {
      return;
    }

    _state = _allowed({
      ..._state,
      ..._compactMap(updates),
      'updatedAt': DateTime.now().toIso8601String(),
    });
    await _save();
  }

  Future<void> _save() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_sessionStorageKey);
    if (_state.isEmpty) {
      await prefs.remove(_storageKey);
    } else {
      await prefs.setString(_storageKey, jsonEncode(_state));
    }
  }

  Map<String, dynamic> _compactMap(Map<String, dynamic> value) {
    return Map<String, dynamic>.fromEntries(
      value.entries.where((entry) => entry.value != null),
    );
  }

  Map<String, dynamic> _sanitizeDynamicMap(Map<String, dynamic> value) {
    return Map<String, dynamic>.fromEntries(
      value.entries.map((entry) {
        final nextValue = _sanitizeValue(entry.value);
        if (nextValue == null) {
          return null;
        }
        return MapEntry(entry.key, nextValue);
      }).whereType<MapEntry<String, dynamic>>(),
    );
  }

  dynamic _sanitizeValue(dynamic value) {
    if (value == null) {
      return null;
    }

    if (value is String) {
      return _trim(value);
    }

    if (value is num || value is bool) {
      return value;
    }

    if (value is List) {
      final nextList = value
          .map(_sanitizeValue)
          .where((entry) => entry != null)
          .toList();
      return nextList.isEmpty ? null : nextList;
    }

    if (value is Map<String, dynamic>) {
      final nextMap = _sanitizeDynamicMap(value);
      return nextMap.isEmpty ? null : nextMap;
    }

    if (value is Map) {
      final nextMap = _sanitizeDynamicMap(
        value.map((key, entryValue) => MapEntry(key.toString(), entryValue)),
      );
      return nextMap.isEmpty ? null : nextMap;
    }

    return _trim(value.toString());
  }

  Map<String, dynamic> _extractPayload(Map<String, dynamic> payload) {
    final nestedPayload = payload['payload'];
    if (nestedPayload is Map<String, dynamic>) {
      return nestedPayload;
    }
    return payload;
  }

  String? _findStringValue(Map<String, dynamic> payload, List<String> keys) {
    for (final entry in payload.entries) {
      final normalizedKey = entry.key.toLowerCase();
      if (keys.any((key) => normalizedKey == key)) {
        final normalizedValue = _trim(entry.value?.toString());
        if (normalizedValue != null) {
          return normalizedValue;
        }
      }

      final entryValue = entry.value;
      if (entryValue is Map<String, dynamic>) {
        final nestedValue = _findStringValue(entryValue, keys);
        if (nestedValue != null) {
          return nestedValue;
        }
      } else if (entryValue is List) {
        for (final listValue in entryValue) {
          if (listValue is Map<String, dynamic>) {
            final nestedValue = _findStringValue(listValue, keys);
            if (nestedValue != null) {
              return nestedValue;
            }
          }
        }
      }
    }

    return null;
  }

  String? _readString(String key) =>
      _isAllowed(key) ? _trim(_state[key]?.toString()) : null;

  String? _trim(String? value) {
    if (value == null) {
      return null;
    }

    final normalizedValue = value.trim();
    return normalizedValue.isEmpty ? null : normalizedValue;
  }

  String _createId() {
    final randomValue = Random().nextInt(1 << 32).toRadixString(16);
    return 'attr-${DateTime.now().millisecondsSinceEpoch}-$randomValue';
  }
}
