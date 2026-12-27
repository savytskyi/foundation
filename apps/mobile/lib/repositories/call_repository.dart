import 'package:flutter_app/models/call_config_model.dart';
import 'package:flutter_app/models/call_session_model.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/utils/app_logger.dart';

class CallRepository {
  final ApiClient _apiClient;

  CallRepository({required ApiClient apiClient}) : _apiClient = apiClient;

  Future<CallConfig> getConfig() async {
    try {
      final data = await _apiClient.get('/api/calls/config');
      return CallConfig.fromJson(Map<String, dynamic>.from(data));
    } catch (error) {
      AppLogger.logError('CallRepository.getConfig', error);
      rethrow;
    }
  }

  Future<CallSession> createCall({
    required String participantId,
    bool isVideo = true,
  }) async {
    try {
      final data = await _apiClient.post(
        '/api/calls',
        data: {'participantId': participantId, 'isVideo': isVideo},
      );
      return CallSession.fromJson(Map<String, dynamic>.from(data));
    } catch (error) {
      AppLogger.logError('CallRepository.createCall', error);
      rethrow;
    }
  }

  Future<List<CallSession>> getIncomingCalls() async {
    try {
      final data = await _apiClient.get('/api/calls/incoming');
      final callsJson = (data as List?) ?? [];
      return callsJson
          .map((call) => CallSession.fromJson(Map<String, dynamic>.from(call)))
          .toList();
    } catch (error) {
      AppLogger.logError('CallRepository.getIncomingCalls', error);
      rethrow;
    }
  }

  Future<CallSession> getCall(String callId) async {
    try {
      final data = await _apiClient.get('/api/calls/$callId');
      return CallSession.fromJson(Map<String, dynamic>.from(data));
    } catch (error) {
      AppLogger.logError('CallRepository.getCall', error);
      rethrow;
    }
  }

  Future<CallSession> acceptCall(String callId) async {
    try {
      final data = await _apiClient.post('/api/calls/$callId/accept');
      return CallSession.fromJson(Map<String, dynamic>.from(data));
    } catch (error) {
      AppLogger.logError('CallRepository.acceptCall', error);
      rethrow;
    }
  }

  Future<CallSession> declineCall(String callId) async {
    try {
      final data = await _apiClient.post('/api/calls/$callId/decline');
      return CallSession.fromJson(Map<String, dynamic>.from(data));
    } catch (error) {
      AppLogger.logError('CallRepository.declineCall', error);
      rethrow;
    }
  }

  Future<CallSession> missCall(String callId) async {
    try {
      final data = await _apiClient.post('/api/calls/$callId/miss');
      return CallSession.fromJson(Map<String, dynamic>.from(data));
    } catch (error) {
      AppLogger.logError('CallRepository.missCall', error);
      rethrow;
    }
  }

  Future<CallSession> endCall(String callId) async {
    try {
      final data = await _apiClient.post('/api/calls/$callId/end');
      return CallSession.fromJson(Map<String, dynamic>.from(data));
    } catch (error) {
      AppLogger.logError('CallRepository.endCall', error);
      rethrow;
    }
  }

  Future<bool> getBusyStatus({String? participantId}) async {
    try {
      final query = participantId != null && participantId.isNotEmpty
          ? '?participantId=${Uri.encodeComponent(participantId)}'
          : '';
      final data = await _apiClient.get('/api/calls/busy-status$query');
      final map = data is Map
          ? Map<String, dynamic>.from(data)
          : <String, dynamic>{};
      return map['busy'] == true;
    } catch (error) {
      AppLogger.logError('CallRepository.getBusyStatus', error);
      rethrow;
    }
  }
}
