import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/message_model.dart';

void main() {
  group('Message', () {
    final testTimestamp = DateTime(2024, 1, 15, 10, 30, 0);

    group('constructor', () {
      test('creates Message with all required fields', () {
        final message = Message(
          id: '123',
          senderId: 'user456',
          content: 'Hello world',
          timestamp: testTimestamp,
        );

        expect(message.id, '123');
        expect(message.senderId, 'user456');
        expect(message.content, 'Hello world');
        expect(message.timestamp, testTimestamp);
        expect(message.isRead, false); // default value
      });

      test('creates Message with isRead set to true', () {
        final message = Message(
          id: '123',
          senderId: 'user456',
          content: 'Hello world',
          timestamp: testTimestamp,
          isRead: true,
        );

        expect(message.isRead, true);
      });
    });

    group('fromJson', () {
      test('creates Message from valid JSON', () {
        final json = {
          'id': '123',
          'senderId': 'user456',
          'content': 'Hello world',
          'timestamp': '2024-01-15T10:30:00.000Z',
          'isRead': true,
        };

        final message = Message.fromJson(json);

        expect(message.id, '123');
        expect(message.senderId, 'user456');
        expect(message.content, 'Hello world');
        expect(message.timestamp, DateTime.parse('2024-01-15T10:30:00.000Z'));
        expect(message.isRead, true);
      });

      test('creates Message from JSON without isRead field', () {
        final json = {
          'id': '123',
          'senderId': 'user456',
          'content': 'Hello world',
          'timestamp': '2024-01-15T10:30:00.000Z',
        };

        final message = Message.fromJson(json);

        expect(message.isRead, false); // default value
      });

      test('creates Message from JSON with null isRead field', () {
        final json = {
          'id': '123',
          'senderId': 'user456',
          'content': 'Hello world',
          'timestamp': '2024-01-15T10:30:00.000Z',
          'isRead': null,
        };

        final message = Message.fromJson(json);

        expect(message.isRead, false); // default value
      });

      test('creates Message from JSON with false isRead field', () {
        final json = {
          'id': '123',
          'senderId': 'user456',
          'content': 'Hello world',
          'timestamp': '2024-01-15T10:30:00.000Z',
          'isRead': false,
        };

        final message = Message.fromJson(json);

        expect(message.isRead, false);
      });

      test('handles different timestamp formats', () {
        final timestamps = [
          '2024-01-15T10:30:00.000Z',
          '2024-01-15T10:30:00Z',
          '2024-01-15T10:30:00.000',
          '2024-01-15T10:30:00',
        ];

        for (final timestampStr in timestamps) {
          final json = {
            'id': '123',
            'senderId': 'user456',
            'content': 'Hello world',
            'timestamp': timestampStr,
          };

          final message = Message.fromJson(json);
          expect(message.timestamp, isA<DateTime>());
        }
      });
    });

    group('toJson', () {
      test('converts Message to JSON', () {
        final message = Message(
          id: '123',
          senderId: 'user456',
          content: 'Hello world',
          timestamp: testTimestamp,
          isRead: true,
        );

        final json = message.toJson();

        expect(json, {
          'id': '123',
          'senderId': 'user456',
          'content': 'Hello world',
          'timestamp': testTimestamp.toIso8601String(),
          'isRead': true,
        });
      });

      test('converts Message with isRead false to JSON', () {
        final message = Message(
          id: '123',
          senderId: 'user456',
          content: 'Hello world',
          timestamp: testTimestamp,
          isRead: false,
        );

        final json = message.toJson();

        expect(json['isRead'], false);
      });

      test('converts Message with default isRead to JSON', () {
        final message = Message(
          id: '123',
          senderId: 'user456',
          content: 'Hello world',
          timestamp: testTimestamp,
        );

        final json = message.toJson();

        expect(json['isRead'], false);
      });
    });

    group('JSON serialization round trip', () {
      test('fromJson and toJson are consistent', () {
        final originalMessage = Message(
          id: '123',
          senderId: 'user456',
          content: 'Hello world',
          timestamp: testTimestamp,
          isRead: true,
        );

        final json = originalMessage.toJson();
        final reconstructedMessage = Message.fromJson(json);

        expect(reconstructedMessage.id, originalMessage.id);
        expect(reconstructedMessage.senderId, originalMessage.senderId);
        expect(reconstructedMessage.content, originalMessage.content);
        expect(reconstructedMessage.timestamp, originalMessage.timestamp);
        expect(reconstructedMessage.isRead, originalMessage.isRead);
      });

      test('handles empty content', () {
        final message = Message(
          id: '123',
          senderId: 'user456',
          content: '',
          timestamp: testTimestamp,
        );

        final json = message.toJson();
        final reconstructed = Message.fromJson(json);

        expect(reconstructed.content, '');
      });

      test('handles special characters in content', () {
        const specialContent =
            'Hello! 🚀 This is a test with special chars: @#\$%^&*()';
        final message = Message(
          id: '123',
          senderId: 'user456',
          content: specialContent,
          timestamp: testTimestamp,
        );

        final json = message.toJson();
        final reconstructed = Message.fromJson(json);

        expect(reconstructed.content, specialContent);
      });
    });

    group('edge cases', () {
      test('handles very long IDs', () {
        final longId = List.filled(1000, 'a').join();
        final message = Message(
          id: longId,
          senderId: 'user456',
          content: 'Hello world',
          timestamp: testTimestamp,
        );

        expect(message.id, longId);

        final json = message.toJson();
        final reconstructed = Message.fromJson(json);
        expect(reconstructed.id, longId);
      });

      test('handles very long content', () {
        final longContent = List.filled(
          100,
          'This is a very long message content. ',
        ).join();
        final message = Message(
          id: '123',
          senderId: 'user456',
          content: longContent,
          timestamp: testTimestamp,
        );

        expect(message.content, longContent);

        final json = message.toJson();
        final reconstructed = Message.fromJson(json);
        expect(reconstructed.content, longContent);
      });

      test('handles different timestamp precisions', () {
        final timestamps = [
          DateTime(2024, 1, 15, 10, 30, 0),
          DateTime(2024, 1, 15, 10, 30, 0, 123),
          DateTime(2024, 1, 15, 10, 30, 0, 123, 456),
        ];

        for (final timestamp in timestamps) {
          final message = Message(
            id: '123',
            senderId: 'user456',
            content: 'Hello world',
            timestamp: timestamp,
          );

          final json = message.toJson();
          final reconstructed = Message.fromJson(json);

          // Note: JSON serialization might lose microsecond precision
          expect(
            reconstructed.timestamp.millisecondsSinceEpoch,
            closeTo(timestamp.millisecondsSinceEpoch, 1000),
          );
        }
      });
    });
  });
}
