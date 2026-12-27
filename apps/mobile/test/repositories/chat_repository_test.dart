import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/chat_config_model.dart';
import 'package:flutter_app/models/chat_room_model.dart';
import 'package:flutter_app/models/message_model.dart';
import 'package:flutter_app/repositories/chat_repository.dart';

import '../blocs/auth/auth_bloc_test.mocks.dart' show MockApiClient;
import 'package:mockito/mockito.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('ChatRepository', () {
    late MockApiClient mockApiClient;
    late ChatRepository repository;

    setUp(() {
      mockApiClient = MockApiClient();
      when(mockApiClient.baseUrl).thenReturn('http://test');
      repository = ChatRepository(apiClient: mockApiClient);
    });

    test('getConfig returns parsed config', () async {
      when(
        mockApiClient.get('/api/chat/config'),
      ).thenAnswer((_) async => {'provider': 'simple', 'pollIntervalMs': 4000});

      final config = await repository.getConfig();

      expect(config, isA<ChatConfig>());
      expect(config.provider, 'simple');
      expect(config.pollIntervalMs, 4000);
      verify(mockApiClient.get('/api/chat/config')).called(1);
    });

    test('getDefaultRoom returns room', () async {
      when(mockApiClient.get('/api/chat/rooms/default')).thenAnswer(
        (_) async => {
          'id': 'room-1',
          'participants': [
            {'id': 'user-1', 'name': 'User One'},
            {'id': 'user-2', 'name': 'User Two'},
          ],
        },
      );

      final room = await repository.getDefaultRoom();

      expect(room, isA<ChatRoom>());
      expect(room.id, 'room-1');
      verify(mockApiClient.get('/api/chat/rooms/default')).called(1);
    });

    test('getRooms returns list of rooms', () async {
      when(mockApiClient.get('/api/chat/rooms')).thenAnswer(
        (_) async => [
          {
            'id': 'room-1',
            'unreadCount': 2,
            'participants': [
              {'id': 'user-1', 'name': 'User One'},
            ],
          },
          {
            'id': 'room-2',
            'participants': [
              {'id': 'user-2', 'name': 'User Two'},
            ],
          },
        ],
      );

      final rooms = await repository.getRooms();

      expect(rooms.length, 2);
      expect(rooms.first.id, 'room-1');
      expect(rooms.first.unreadCount, 2);
      expect(rooms.last.id, 'room-2');
      verify(mockApiClient.get('/api/chat/rooms')).called(1);
    });

    test('getRooms rejects an empty answer', () async {
      when(mockApiClient.get('/api/chat/rooms')).thenAnswer((_) async => null);

      await expectLater(repository.getRooms(), throwsA(isA<ApiException>()));
      verify(mockApiClient.get('/api/chat/rooms')).called(1);
    });

    test('getMessages includes after and limit query params', () async {
      final after = DateTime.utc(2024, 1, 1);
      when(mockApiClient.get(any)).thenAnswer(
        (_) async => [
          {
            'id': 'message-1',
            'roomId': 'room-1',
            'senderId': 'user-1',
            'content': 'Hello',
            'timestamp': after.toIso8601String(),
            'isRead': false,
          },
        ],
      );

      final messages = await repository.getMessages(
        'room-1',
        after: after,
        limit: 20,
      );

      expect(messages, isA<List<Message>>());
      expect(messages.first.content, 'Hello');
      final captured =
          verify(mockApiClient.get(captureAny)).captured.single as String;
      expect(captured, contains('/api/chat/rooms/room-1/messages'));
      expect(captured, contains('after='));
      expect(captured, contains('limit=20'));
    });

    test('getMessages omits query string when no params', () async {
      when(mockApiClient.get(any)).thenAnswer(
        (_) async => [
          {
            'id': 'message-1',
            'senderId': 'user-1',
            'content': 'Hello',
            'timestamp': DateTime.utc(2024, 1, 1).toIso8601String(),
            'isRead': false,
          },
        ],
      );

      await repository.getMessages('room-1', limit: 0);

      final captured =
          verify(mockApiClient.get(captureAny)).captured.single as String;
      expect(captured, '/api/chat/rooms/room-1/messages');
    });

    test('getMessages rejects an empty answer', () async {
      when(
        mockApiClient.get('/api/chat/rooms/room-1/messages?limit=50'),
      ).thenAnswer((_) async => null);

      await expectLater(
        repository.getMessages('room-1'),
        throwsA(isA<ApiException>()),
      );
      verify(
        mockApiClient.get('/api/chat/rooms/room-1/messages?limit=50'),
      ).called(1);
    });

    test('sendMessage posts content', () async {
      when(
        mockApiClient.post(
          '/api/chat/rooms/room-1/messages',
          data: {'content': 'Hello'},
        ),
      ).thenAnswer(
        (_) async => {
          'id': 'message-1',
          'roomId': 'room-1',
          'senderId': 'user-1',
          'content': 'Hello',
          'timestamp': DateTime.utc(2024, 1, 1).toIso8601String(),
          'isRead': false,
        },
      );

      final message = await repository.sendMessage('room-1', 'Hello');

      expect(message, isA<Message>());
      expect(message.id, 'message-1');
      verify(
        mockApiClient.post(
          '/api/chat/rooms/room-1/messages',
          data: {'content': 'Hello'},
        ),
      ).called(1);
    });

    test(
      'markRoomRead posts to read endpoint and returns read count',
      () async {
        when(
          mockApiClient.post('/api/chat/rooms/room-1/read'),
        ).thenAnswer((_) async => {'readCount': 2});

        final readCount = await repository.markRoomRead('room-1');

        expect(readCount, 2);
        verify(mockApiClient.post('/api/chat/rooms/room-1/read')).called(1);
      },
    );

    test('markRoomRead returns zero when readCount is missing', () async {
      when(
        mockApiClient.post('/api/chat/rooms/room-1/read'),
      ).thenAnswer((_) async => {});

      final readCount = await repository.markRoomRead('room-1');

      expect(readCount, 0);
      verify(mockApiClient.post('/api/chat/rooms/room-1/read')).called(1);
    });

    test('getConfig propagates API failures', () async {
      final error = StateError('config failed');
      when(
        mockApiClient.get('/api/chat/config'),
      ).thenAnswer((_) async => throw error);

      await expectLater(repository.getConfig(), throwsA(same(error)));
      verify(mockApiClient.get('/api/chat/config')).called(1);
    });

    test('getDefaultRoom propagates API failures', () async {
      final error = StateError('default room failed');
      when(
        mockApiClient.get('/api/chat/rooms/default'),
      ).thenAnswer((_) async => throw error);

      await expectLater(repository.getDefaultRoom(), throwsA(same(error)));
      verify(mockApiClient.get('/api/chat/rooms/default')).called(1);
    });

    test('getRooms propagates API failures', () async {
      final error = StateError('rooms failed');
      when(
        mockApiClient.get('/api/chat/rooms'),
      ).thenAnswer((_) async => throw error);

      await expectLater(repository.getRooms(), throwsA(same(error)));
      verify(mockApiClient.get('/api/chat/rooms')).called(1);
    });

    test('getMessages propagates API failures', () async {
      final error = StateError('messages failed');
      when(
        mockApiClient.get('/api/chat/rooms/room-1/messages?limit=10'),
      ).thenAnswer((_) async => throw error);

      await expectLater(
        repository.getMessages('room-1', limit: 10),
        throwsA(same(error)),
      );
      verify(
        mockApiClient.get('/api/chat/rooms/room-1/messages?limit=10'),
      ).called(1);
    });

    test('sendMessage propagates API failures', () async {
      final error = StateError('send failed');
      when(
        mockApiClient.post(
          '/api/chat/rooms/room-1/messages',
          data: {'content': 'Hello'},
        ),
      ).thenAnswer((_) async => throw error);

      await expectLater(
        repository.sendMessage('room-1', 'Hello'),
        throwsA(same(error)),
      );
      verify(
        mockApiClient.post(
          '/api/chat/rooms/room-1/messages',
          data: {'content': 'Hello'},
        ),
      ).called(1);
    });

    test('markRoomRead propagates API failures', () async {
      final error = StateError('read failed');
      when(
        mockApiClient.post('/api/chat/rooms/room-1/read'),
      ).thenAnswer((_) async => throw error);

      await expectLater(
        repository.markRoomRead('room-1'),
        throwsA(same(error)),
      );
      verify(mockApiClient.post('/api/chat/rooms/room-1/read')).called(1);
    });
  });
}
