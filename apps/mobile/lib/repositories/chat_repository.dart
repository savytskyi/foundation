// lib/repositories/chat_repository.dart
import 'package:flutter_app/models/chat_config_model.dart';
import 'package:flutter_app/models/chat_room_model.dart';
import 'package:flutter_app/models/message_model.dart' show Message;
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/utils/app_logger.dart';

class ChatRepository {
  final ApiClient _apiClient;

  ChatRepository({required ApiClient apiClient}) : _apiClient = apiClient;

  Future<ChatConfig> getConfig() async {
    try {
      final data = await _apiClient.get('/api/chat/config');
      return ChatConfig.fromJson(expectMap(data));
    } catch (error) {
      AppLogger.logError('ChatRepository.getConfig', error);
      rethrow;
    }
  }

  Future<ChatRoom> getDefaultRoom() async {
    try {
      final data = await _apiClient.get('/api/chat/rooms/default');
      return ChatRoom.fromJson(expectMap(data));
    } catch (error) {
      AppLogger.logError('ChatRepository.getDefaultRoom', error);
      rethrow;
    }
  }

  Future<List<ChatRoom>> getRooms() async {
    try {
      final data = await _apiClient.get('/api/chat/rooms');
      final roomsJson = expectList(data);
      return roomsJson
          .map((room) => ChatRoom.fromJson(Map<String, dynamic>.from(room)))
          .toList();
    } catch (error) {
      AppLogger.logError('ChatRepository.getRooms', error);
      rethrow;
    }
  }

  Future<List<Message>> getMessages(
    String roomId, {
    DateTime? after,
    String? afterId,
    List<String>? readIds,
    int limit = 50,
  }) async {
    try {
      final queryParams = <String, String>{};
      if (after != null) {
        queryParams['after'] = after.toIso8601String();
        if (afterId != null) queryParams['afterId'] = afterId;
      }
      if (readIds != null) {
        queryParams['readIds'] = readIds.join(',');
      } else if (limit > 0) {
        queryParams['limit'] = limit.toString();
      }

      final queryString = queryParams.isEmpty
          ? ''
          : '?${queryParams.entries.map((entry) => '${entry.key}=${Uri.encodeComponent(entry.value)}').join('&')}';

      final data = await _apiClient.get(
        '/api/chat/rooms/$roomId/messages$queryString',
      );
      final messagesJson = expectList(data);
      return messagesJson
          .map(
            (message) => Message.fromJson(Map<String, dynamic>.from(message)),
          )
          .toList();
    } catch (error) {
      AppLogger.logError('ChatRepository.getMessages', error);
      rethrow;
    }
  }

  Future<Message> sendMessage(
    String roomId,
    String content, {
    String? requestId,
  }) async {
    try {
      final data = await _apiClient.post(
        '/api/chat/rooms/$roomId/messages',
        data: {
          'content': content,
          if (requestId != null) 'requestId': requestId,
        },
      );
      return Message.fromJson(expectMap(data));
    } catch (error) {
      AppLogger.logError('ChatRepository.sendMessage', error);
      rethrow;
    }
  }

  Future<int> markRoomRead(String roomId) async {
    try {
      final data = await _apiClient.post('/api/chat/rooms/$roomId/read');
      final response = Map<String, dynamic>.from(data as Map);
      return (response['readCount'] as num?)?.toInt() ?? 0;
    } catch (error) {
      AppLogger.logError('ChatRepository.markRoomRead', error);
      rethrow;
    }
  }
}
