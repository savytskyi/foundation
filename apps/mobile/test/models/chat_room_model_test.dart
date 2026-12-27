import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/chat_room_model.dart';

void main() {
  group('ChatRoom', () {
    test('parses participants and last message', () {
      final room = ChatRoom.fromJson({
        'id': 'room-1',
        'participants': [
          {'id': 'user-1', 'name': 'User One', 'profilePhotoUrl': null},
          {
            'id': 'user-2',
            'name': 'User Two',
            'profilePhotoUrl': 'https://img.test/avatar.png',
          },
        ],
        'unreadCount': 3,
        'lastMessage': {
          'id': 'message-1',
          'roomId': 'room-1',
          'senderId': 'user-1',
          'content': 'Hello',
          'timestamp': '2024-01-01T00:00:00.000Z',
          'isRead': false,
        },
      });

      expect(room.id, 'room-1');
      expect(room.participants.length, 2);
      expect(room.participants.first.name, 'User One');
      expect(room.participants.last.profilePhotoUrl, isNotNull);
      expect(room.lastMessage?.content, 'Hello');
      expect(room.unreadCount, 3);
    });
  });
}
