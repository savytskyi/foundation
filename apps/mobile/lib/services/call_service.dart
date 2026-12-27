import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_app/config/app_config.dart';
import 'package:flutter_app/config/app_constants.dart';
import 'package:flutter_app/models/call_config_model.dart';
import 'package:flutter_app/models/call_session_model.dart';
import 'package:flutter_app/repositories/call_repository.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:flutter_callkit_incoming/flutter_callkit_incoming.dart';
import 'package:flutter_callkit_incoming/entities/entities.dart';
import 'package:permission_handler/permission_handler.dart';

class CallScreenArgs {
  final CallSession call;
  final CallConfig config;
  final bool isOutgoing;

  const CallScreenArgs({
    required this.call,
    required this.config,
    this.isOutgoing = false,
  });
}

class CallInvite {
  final String callId;
  final String callerName;
  final String? callerAvatar;
  final bool isVideo;
  final int? ringExpiresAt;

  const CallInvite({
    required this.callId,
    required this.callerName,
    required this.isVideo,
    this.callerAvatar,
    this.ringExpiresAt,
  });

  static CallInvite? fromPush(Map<String, dynamic> data) {
    if (data['type']?.toString() != 'call') {
      return null;
    }
    final callId = data['callId']?.toString();
    if (callId == null || callId.isEmpty) return null;

    final name = data['callerName']?.toString() ?? 'Incoming call';
    final avatar = data['callerAvatar']?.toString();
    final isVideoRaw = data['isVideo']?.toString().toLowerCase();
    final isVideo = isVideoRaw == 'true' || isVideoRaw == '1';

    return CallInvite(
      callId: callId,
      callerName: name,
      callerAvatar: avatar,
      isVideo: isVideo,
      ringExpiresAt: int.tryParse(data['ringExpiresAt']?.toString() ?? ''),
    );
  }
}

abstract class CallKitClient {
  Stream<CallEvent?> get onEvent;

  Future<dynamic> getDevicePushTokenVoIP();

  Future<void> endCall(String callId);

  Future<void> showCallkitIncoming(CallKitParams params);
}

class FlutterCallKitClient implements CallKitClient {
  @override
  Stream<CallEvent?> get onEvent => FlutterCallkitIncoming.onEvent;

  @override
  Future<dynamic> getDevicePushTokenVoIP() =>
      FlutterCallkitIncoming.getDevicePushTokenVoIP();

  @override
  Future<void> endCall(String callId) => FlutterCallkitIncoming.endCall(callId);

  @override
  Future<void> showCallkitIncoming(CallKitParams params) =>
      FlutterCallkitIncoming.showCallkitIncoming(params);
}

class CallService {
  static final CallService instance = CallService._internal();
  factory CallService() => instance;

  CallService._internal();

  CallKitClient _callKitClient = FlutterCallKitClient();
  final List<_PendingCallKitEvent> _pendingCallKitEvents = [];
  CallRepository? _repository;
  ApiClient? _apiClient;
  CallConfig? _config;
  String? _currentVoipToken;
  String? _registeredVoipTokenId;
  String? _registeredVoipTokenValue;
  Timer? _incomingPoller;
  StreamSubscription<CallEvent?>? _callKitSubscription;
  final Set<String> _seenIncomingCalls = {};
  final Set<String> _polledRings = {};
  final Set<String> _dismissedRings = {};

  bool _initialized = false;
  bool _isPolling = false;
  void Function(CallScreenArgs args)? _navigateToCall;
  void Function(String message)? _onError;

  CallConfig? get config => _config;

  void setNavigationHandler(void Function(CallScreenArgs args) handler) {
    _navigateToCall = handler;
  }

  void setErrorHandler(void Function(String message) handler) {
    _onError = handler;
  }

  @visibleForTesting
  void setCallKitClientForTests(CallKitClient client) {
    _callKitClient = client;
  }

  Future<void> setApiClient(ApiClient apiClient) async {
    _apiClient = apiClient;
    _repository = CallRepository(apiClient: apiClient);
    await _drainPendingCallKitEvents();
  }

  Future<void> reset() async {
    _incomingPoller?.cancel();
    _incomingPoller = null;
    await _callKitSubscription?.cancel();
    _callKitSubscription = null;
    _pendingCallKitEvents.clear();
    _seenIncomingCalls.clear();
    final rings = _polledRings.toList();
    _polledRings.clear();
    _dismissedRings.clear();
    _initialized = false;
    _config = null;
    _currentVoipToken = null;
    _registeredVoipTokenId = null;
    _registeredVoipTokenValue = null;
    _repository = null;
    _apiClient = null;
    final client = _callKitClient;
    _callKitClient = FlutterCallKitClient();
    for (final id in rings) {
      try {
        await client.endCall(id);
      } catch (error) {
        AppLogger.logError('CallService.reset', error);
      }
    }
  }

  Future<void> initialize() async {
    if (!AppConfig.callsEnabled || _initialized || _repository == null) return;

    if (!PlatformHelper.isMobile || kIsWeb) {
      return;
    }

    try {
      _initialized = true; // Also while waiting, so that it runs only once.
      final repository = _repository!;
      final config = await repository.getConfig();
      if (!identical(repository, _repository)) return; // Signed out meanwhile.
      _config = config;
      if (!(_config?.enabled ?? false)) return;
      await _syncVoipToken();
      _listenToCallKitEvents();
      _startIncomingPolling();
    } catch (error) {
      _initialized = false;
      AppLogger.logError('CallService.initialize', error);
    }
  }

  Future<void> startOutgoingCall({
    required String participantId,
    bool isVideo = true,
  }) async {
    if (!PlatformHelper.isMobile || kIsWeb) {
      throw Exception('Calls are available on mobile only');
    }
    if (_repository == null) {
      throw Exception('Call service is not initialized');
    }

    final config = _config ?? await _repository!.getConfig();
    if (!config.enabled) {
      throw Exception('Calls are disabled');
    }

    final hasPermissions = await _ensurePermissions(isVideo: isVideo);
    if (!hasPermissions) {
      throw Exception('Permissions are required to start the call.');
    }

    final isSelfBusy = await _repository!.getBusyStatus();
    if (isSelfBusy) {
      throw Exception('You are already in a call');
    }

    final isRecipientBusy = await _repository!.getBusyStatus(
      participantId: participantId,
    );
    if (isRecipientBusy) {
      throw Exception('User is busy');
    }

    final call = await _repository!.createCall(
      participantId: participantId,
      isVideo: isVideo,
    );

    _navigateToCall?.call(
      CallScreenArgs(call: call, config: config, isOutgoing: true),
    );
  }

  Future<void> handleIncomingPush(Map<String, dynamic> data) async {
    if (!AppConfig.callsEnabled || !PlatformHelper.isMobile || kIsWeb) return;
    final type = data['type']?.toString();
    if (type == 'call_end') {
      final callId = data['callId']?.toString();
      if (callId != null && callId.isNotEmpty) {
        _seenIncomingCalls.add(callId);
        _polledRings.remove(callId);
        _dismissedRings.add(callId);
        await _callKitClient.endCall(callId);
      }
      return;
    }

    final invite = CallInvite.fromPush(data);
    if (invite == null) return;
    if (!_seenIncomingCalls.add(invite.callId)) return;
    await _showIncomingCallkit(invite);
  }

  void _listenToCallKitEvents() {
    _callKitSubscription?.cancel();
    _callKitSubscription = _callKitClient.onEvent.listen((event) async {
      if (event == null) return;
      final body = event.body is Map
          ? Map<dynamic, dynamic>.from(event.body as Map)
          : <dynamic, dynamic>{};
      try {
        await handleCallKitEvent(event.event, body);
      } catch (error) {
        AppLogger.logError('CallService.onCallKitEvent', error);
      }
    });
  }

  @visibleForTesting
  Future<void> handleCallKitEvent(
    Event eventName,
    Map<dynamic, dynamic> body,
  ) async {
    if (_repository == null) {
      _pendingCallKitEvents.add(_PendingCallKitEvent(eventName, body));
      return;
    }

    final extra = body['extra'] is Map
        ? Map<dynamic, dynamic>.from(body['extra'] as Map)
        : <dynamic, dynamic>{};
    final callId = (body['id'] ?? body['callId'] ?? extra['callId'])
        ?.toString();

    if (eventName == Event.actionDidUpdateDevicePushTokenVoip) {
      final token = body['deviceTokenVoIP']?.toString();
      if (token != null && token.isNotEmpty) {
        await _registerVoipToken(token);
      }
      return;
    }

    if (eventName == Event.actionCallAccept) {
      if (callId == null || callId.isEmpty) return;
      _polledRings.remove(callId);
      final repository = _repository!;
      final isVideo = _resolveIsVideo(body, extra);
      final hasPermissions = await _ensurePermissions(isVideo: isVideo);
      if (!hasPermissions) {
        _reportError('Permissions are required to start the call.');
        return;
      }
      try {
        if (!identical(repository, _repository)) return;
        final config = _config ?? await repository.getConfig();
        if (!identical(repository, _repository)) return;
        final call = await repository.acceptCall(callId);
        if (!identical(repository, _repository) || !call.isActive) return;
        _navigateToCall?.call(CallScreenArgs(call: call, config: config));
      } catch (error) {
        AppLogger.logError('CallService.acceptCall', error);
        _reportError('Call failed. Please try again.');
      }
      return;
    }

    if (eventName == Event.actionCallDecline) {
      if (callId == null || callId.isEmpty) return;
      _polledRings.remove(callId);
      await _repository!.declineCall(callId);
      return;
    }

    if (eventName == Event.actionCallTimeout) {
      if (callId == null || callId.isEmpty) return;
      _polledRings.remove(callId);
      await _repository!.missCall(callId);
      return;
    }

    if (eventName == Event.actionCallEnded) {
      if (callId == null || callId.isEmpty) return;
      if (_dismissedRings.remove(callId)) return;
      await _repository!.endCall(callId);
    }
  }

  bool _parseBool(dynamic value) {
    if (value is bool) return value;
    if (value is num) return value == 1;
    if (value is String) {
      return ['true', '1', 'yes', 'on'].contains(value.toLowerCase());
    }
    return false;
  }

  bool _resolveIsVideo(
    Map<dynamic, dynamic> body,
    Map<dynamic, dynamic> extra,
  ) {
    if (extra.containsKey('isVideo')) return _parseBool(extra['isVideo']);
    if (body.containsKey('isVideo')) return _parseBool(body['isVideo']);
    if (body.containsKey('type')) return _parseBool(body['type']);
    return false;
  }

  Future<bool> _ensurePermissions({required bool isVideo}) async {
    if (!PlatformHelper.isMobile || kIsWeb) return true;
    final permissions = <Permission>[Permission.microphone];
    if (isVideo) {
      permissions.add(Permission.camera);
    }
    final statuses = await permissions.request();
    return statuses.values.every((status) => status.isGranted);
  }

  void _reportError(String message) {
    _onError?.call(message);
  }

  Future<void> _drainPendingCallKitEvents() async {
    if (_repository == null || _pendingCallKitEvents.isEmpty) return;

    final pending = List<_PendingCallKitEvent>.from(_pendingCallKitEvents);
    _pendingCallKitEvents.clear();

    for (final event in pending) {
      await handleCallKitEvent(event.eventName, event.body);
    }
  }

  Future<void> _syncVoipToken() async {
    if (!PlatformHelper.isIOS) return;
    try {
      final token = await _callKitClient.getDevicePushTokenVoIP();
      if (token != null && token.toString().isNotEmpty) {
        await _registerVoipToken(token.toString());
      }
    } catch (error) {
      AppLogger.logError('CallService.syncVoipToken', error);
    }
  }

  Future<void> _registerVoipToken(String token) async {
    if (_apiClient == null) return;
    try {
      _currentVoipToken = token;
      final response = await _apiClient!.post(
        '/api/users/push-tokens',
        data: {'token': token, 'deviceType': 'IOS', 'pushType': 'APNS_VOIP'},
      );
      if (response is Map) {
        _registeredVoipTokenId = response['id']?.toString();
        _registeredVoipTokenValue = _registeredVoipTokenId == null
            ? null
            : token;
      }
    } catch (error) {
      AppLogger.logError('CallService.registerVoipToken', error);
    }
  }

  Future<void> unregisterVoipToken() async {
    if (!PlatformHelper.isIOS || _apiClient == null) return;

    try {
      var token = _currentVoipToken;
      if (token == null || token.isEmpty) {
        final deviceToken = await _callKitClient.getDevicePushTokenVoIP();
        token = deviceToken?.toString();
      }

      if (token == null || token.isEmpty) return;

      final registeredTokenId = _registeredVoipTokenValue == token
          ? _registeredVoipTokenId
          : null;
      final tokenId =
          registeredTokenId ?? await _findRegisteredVoipTokenId(token);
      if (tokenId == null) return;

      await _apiClient!.delete(
        '/api/users/push-tokens/${Uri.encodeComponent(tokenId)}',
      );
      _registeredVoipTokenId = null;
      _registeredVoipTokenValue = null;
    } catch (error) {
      AppLogger.logError('CallService.unregisterVoipToken', error);
    }
  }

  Future<String?> _findRegisteredVoipTokenId(String token) async {
    try {
      final response = await _apiClient!.get('/api/users/push-tokens');
      if (response is! List) return null;

      for (final item in response) {
        if (item is! Map) continue;
        if (item['token'] != token) continue;
        if (item['pushType']?.toString() != 'APNS_VOIP') continue;
        return item['id']?.toString();
      }
    } catch (error) {
      AppLogger.logError('CallService.findRegisteredVoipTokenId', error);
    }

    return null;
  }

  void _startIncomingPolling() {
    _incomingPoller?.cancel();
    if (!(_config?.enabled ?? false)) return;

    _incomingPoller = Timer.periodic(
      Duration(milliseconds: _config?.pollIntervalMs ?? 5000),
      (_) => _pollIncomingCalls(),
    );
  }

  Future<void> _pollIncomingCalls() async {
    final repository = _repository;
    if (repository == null || !(_config?.enabled ?? false)) return;
    // In the background, calls arrive as push notifications.
    final lifecycle = WidgetsBinding.instance.lifecycleState;
    if (_isPolling ||
        (lifecycle != null && lifecycle != AppLifecycleState.resumed)) {
      return;
    }

    _isPolling = true;
    try {
      final incoming = await repository.getIncomingCalls();
      if (!identical(repository, _repository)) return;
      final now = DateTime.now().millisecondsSinceEpoch;
      final ringing = incoming.where(
        (call) =>
            call.isRinging &&
            (call.ringExpiresAt == null || call.ringExpiresAt! > now),
      );
      final ringingIds = ringing.map((call) => call.id).toSet();
      for (final id in _polledRings.difference(ringingIds)) {
        if (_polledRings.remove(id)) {
          _dismissedRings.add(id);
          await _callKitClient.endCall(id);
        }
      }
      for (final call in ringing) {
        if (!identical(repository, _repository)) return;
        if (!_seenIncomingCalls.add(call.id)) continue;
        _polledRings.add(call.id);
        await _showIncomingCallkit(
          CallInvite(
            callId: call.id,
            callerName: call.caller?.name ?? 'Incoming call',
            callerAvatar: call.caller?.profilePhotoUrl,
            isVideo: call.isVideo,
            ringExpiresAt: call.ringExpiresAt,
          ),
        );
      }
    } catch (error) {
      AppLogger.logError('CallService.pollIncomingCalls', error);
    } finally {
      _isPolling = false;
    }
  }

  Future<void> _showIncomingCallkit(CallInvite invite) async {
    if (!PlatformHelper.isMobile || kIsWeb) return;
    final deadline = invite.ringExpiresAt;
    final remaining = deadline == null
        ? null
        : deadline - DateTime.now().millisecondsSinceEpoch;
    if (remaining != null && remaining <= 0) return;

    final params = CallKitParams(
      id: invite.callId,
      nameCaller: invite.callerName,
      appName: AppConstants.appName,
      avatar: invite.callerAvatar,
      handle: invite.callerName,
      type: invite.isVideo ? 1 : 0,
      duration: remaining,
      textAccept: 'Accept',
      textDecline: 'Decline',
      extra: {'callId': invite.callId, 'isVideo': invite.isVideo},
      android: AndroidParams(
        isShowLogo: true,
        isShowFullLockedScreen: true,
        backgroundColor: '#0E0E10',
        actionColor: '#FFFFFF',
      ),
      ios: IOSParams(
        handleType: 'generic',
        supportsVideo: invite.isVideo,
        supportsHolding: false,
        supportsDTMF: false,
        supportsGrouping: false,
        supportsUngrouping: false,
      ),
      missedCallNotification: NotificationParams(
        showNotification: true,
        isShowCallback: false,
        subtitle: 'Missed call',
      ),
    );

    await _callKitClient.showCallkitIncoming(params);
  }
}

class _PendingCallKitEvent {
  final Event eventName;
  final Map<dynamic, dynamic> body;

  const _PendingCallKitEvent(this.eventName, this.body);
}
