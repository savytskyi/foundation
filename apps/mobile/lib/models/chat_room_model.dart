import 'package:flutter_app/models/message_model.dart' show Message;

class ChatRoom {
  final String id;
  final List<ChatParticipant> participants;
  final Message? lastMessage;
  final int unreadCount;

  const ChatRoom({
    required this.id,
    required this.participants,
    this.lastMessage,
    this.unreadCount = 0,
  });

  factory ChatRoom.fromJson(Map<String, dynamic> json) {
    final participantsJson = (json['participants'] as List? ?? []);
    final lastMessageJson = json['lastMessage'];

    return ChatRoom(
      id: json['id'],
      participants: participantsJson
          .map(
            (participant) => ChatParticipant.fromJson(
              Map<String, dynamic>.from(participant),
            ),
          )
          .toList(),
      lastMessage: lastMessageJson != null
          ? Message.fromJson(Map<String, dynamic>.from(lastMessageJson))
          : null,
      unreadCount: (json['unreadCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class ChatParticipant {
  final String id;
  final String name;
  final String? profilePhotoUrl;

  const ChatParticipant({
    required this.id,
    required this.name,
    this.profilePhotoUrl,
  });

  factory ChatParticipant.fromJson(Map<String, dynamic> json) {
    return ChatParticipant(
      id: json['id'],
      name: json['name'] ?? 'Unknown',
      profilePhotoUrl: json['profilePhotoUrl'],
    );
  }
}
