import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/call_session_model.dart';

Map<String, dynamic> _buildCallJson({
  String id = 'call-1',
  String status = 'RINGING',
  bool? isVideo,
  List<Map<String, dynamic>>? participants,
  Map<String, dynamic>? caller,
}) {
  return {
    'id': id,
    'roomName': 'room-$id',
    'status': status,
    if (isVideo != null) 'isVideo': isVideo,
    'createdById': 'user-1',
    'createdAt': DateTime.utc(2024, 1, 1).toIso8601String(),
    'updatedAt': DateTime.utc(2024, 1, 1, 0, 1).toIso8601String(),
    if (participants != null) 'participants': participants,
    if (caller != null) 'caller': caller,
    'token': 'token-$id',
    'livekitUrl': 'wss://livekit.test',
  };
}

void main() {
  group('CallSession', () {
    test('fromJson parses participants and caller', () {
      final json = _buildCallJson(
        participants: [
          {
            'id': 'participant-1',
            'userId': 'user-2',
            'status': 'JOINED',
            'joinedAt': DateTime.utc(2024, 1, 1, 0, 2).toIso8601String(),
            'user': {
              'id': 'user-2',
              'name': 'User Two',
              'profilePhotoUrl': 'https://example.com/photo.png',
            },
          },
        ],
        caller: {'id': 'user-1', 'name': 'User One', 'profilePhotoUrl': null},
      );

      final session = CallSession.fromJson(json);

      expect(session.id, 'call-1');
      expect(session.roomName, 'room-call-1');
      expect(session.participants, hasLength(1));
      expect(session.participants.first.userId, 'user-2');
      expect(session.participants.first.user?.name, 'User Two');
      expect(session.caller?.id, 'user-1');
      expect(session.token, 'token-call-1');
      expect(session.livekitUrl, 'wss://livekit.test');
    });

    test('fromJson defaults isVideo to true when missing', () {
      final session = CallSession.fromJson(_buildCallJson(isVideo: null));

      expect(session.isVideo, isTrue);
    });

    test('fromJson handles optional timestamps', () {
      final json = _buildCallJson();
      json['startedAt'] = DateTime.utc(2024, 1, 1, 0, 2).toIso8601String();
      json['endedAt'] = DateTime.utc(2024, 1, 1, 0, 3).toIso8601String();

      final session = CallSession.fromJson(json);

      expect(session.startedAt, isNotNull);
      expect(session.endedAt, isNotNull);
    });

    test('status helpers map to expected values', () {
      final ringing = CallSession.fromJson(_buildCallJson(status: 'RINGING'));
      final active = CallSession.fromJson(_buildCallJson(status: 'ACTIVE'));
      final endedStatuses = ['ENDED', 'DECLINED', 'CANCELED', 'MISSED'];

      expect(ringing.isRinging, isTrue);
      expect(active.isActive, isTrue);
      for (final status in endedStatuses) {
        final session = CallSession.fromJson(_buildCallJson(status: status));
        expect(session.isEnded, isTrue);
      }
    });
  });
}
