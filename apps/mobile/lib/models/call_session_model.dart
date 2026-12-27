class CallSession {
  final String id;
  final String roomName;
  final String status;
  final bool isVideo;
  final String createdById;
  final DateTime createdAt;
  final DateTime updatedAt;
  final DateTime? startedAt;
  final DateTime? endedAt;
  final int? ringExpiresAt;
  final CallUser? caller;
  final List<CallParticipant> participants;
  final String? token;
  final String? livekitUrl;

  const CallSession({
    required this.id,
    required this.roomName,
    required this.status,
    required this.isVideo,
    required this.createdById,
    required this.createdAt,
    required this.updatedAt,
    this.startedAt,
    this.endedAt,
    this.ringExpiresAt,
    this.caller,
    this.participants = const [],
    this.token,
    this.livekitUrl,
  });

  bool get isRinging => status == 'RINGING';
  bool get isActive => status == 'ACTIVE';
  bool get isEnded =>
      status == 'ENDED' ||
      status == 'DECLINED' ||
      status == 'CANCELED' ||
      status == 'MISSED';

  factory CallSession.fromJson(Map<String, dynamic> json) {
    final participantsJson = (json['participants'] as List?) ?? [];
    return CallSession(
      id: json['id'],
      roomName: json['roomName'],
      status: json['status'],
      isVideo: json['isVideo'] ?? true,
      createdById: json['createdById'],
      createdAt: DateTime.parse(json['createdAt']),
      updatedAt: DateTime.parse(json['updatedAt']),
      startedAt: json['startedAt'] != null
          ? DateTime.parse(json['startedAt'])
          : null,
      endedAt: json['endedAt'] != null ? DateTime.parse(json['endedAt']) : null,
      ringExpiresAt: (json['ringExpiresAt'] as num?)?.toInt(),
      caller: json['caller'] != null
          ? CallUser.fromJson(Map<String, dynamic>.from(json['caller']))
          : null,
      participants: participantsJson
          .map(
            (participant) => CallParticipant.fromJson(
              Map<String, dynamic>.from(participant),
            ),
          )
          .toList(),
      token: json['token'],
      livekitUrl: json['livekitUrl'],
    );
  }
}

class CallParticipant {
  final String id;
  final String userId;
  final String status;
  final DateTime? joinedAt;
  final DateTime? leftAt;
  final CallUser? user;

  const CallParticipant({
    required this.id,
    required this.userId,
    required this.status,
    this.joinedAt,
    this.leftAt,
    this.user,
  });

  factory CallParticipant.fromJson(Map<String, dynamic> json) {
    return CallParticipant(
      id: json['id'],
      userId: json['userId'],
      status: json['status'],
      joinedAt: json['joinedAt'] != null
          ? DateTime.parse(json['joinedAt'])
          : null,
      leftAt: json['leftAt'] != null ? DateTime.parse(json['leftAt']) : null,
      user: json['user'] != null
          ? CallUser.fromJson(Map<String, dynamic>.from(json['user']))
          : null,
    );
  }
}

class CallUser {
  final String id;
  final String name;
  final String? profilePhotoUrl;

  const CallUser({required this.id, required this.name, this.profilePhotoUrl});

  factory CallUser.fromJson(Map<String, dynamic> json) {
    return CallUser(
      id: json['id'],
      name: json['name'],
      profilePhotoUrl: json['profilePhotoUrl'],
    );
  }
}
