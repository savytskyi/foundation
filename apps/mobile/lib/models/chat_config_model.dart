class ChatConfig {
  final String provider;
  final int pollIntervalMs;
  final PubNubConfig? pubnub;

  const ChatConfig({
    required this.provider,
    required this.pollIntervalMs,
    this.pubnub,
  });

  bool get usesPubNub {
    final config = pubnub;
    return provider == 'pubnub' &&
        config != null &&
        config.subscribeKey.isNotEmpty &&
        config.uuid.isNotEmpty &&
        config.authKey.isNotEmpty;
  }

  factory ChatConfig.fromJson(Map<String, dynamic> json) {
    return ChatConfig(
      provider: json['provider'] ?? 'simple',
      pollIntervalMs: json['pollIntervalMs'] ?? 5000,
      pubnub: json['pubnub'] != null
          ? PubNubConfig.fromJson(Map<String, dynamic>.from(json['pubnub']))
          : null,
    );
  }
}

class PubNubConfig {
  final String subscribeKey;
  final String uuid;
  final String authKey;
  final String? origin;

  const PubNubConfig({
    required this.subscribeKey,
    required this.uuid,
    required this.authKey,
    this.origin,
  });

  factory PubNubConfig.fromJson(Map<String, dynamic> json) {
    return PubNubConfig(
      subscribeKey: json['subscribeKey'],
      uuid: json['uuid'],
      authKey: json['authKey'] ?? '',
      origin: json['origin'],
    );
  }
}
