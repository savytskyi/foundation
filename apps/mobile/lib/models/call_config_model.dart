class CallConfig {
  final bool enabled;
  final String provider;
  final int pollIntervalMs;
  final bool supportsAudio;
  final bool supportsVideo;
  final LiveKitConfig? livekit;

  const CallConfig({
    required this.enabled,
    required this.provider,
    required this.pollIntervalMs,
    required this.supportsAudio,
    required this.supportsVideo,
    this.livekit,
  });

  bool get usesLiveKit => enabled && provider == 'livekit' && livekit != null;

  factory CallConfig.fromJson(Map<String, dynamic> json) {
    return CallConfig(
      enabled: json['enabled'] ?? false,
      provider: json['provider'] ?? 'none',
      pollIntervalMs: json['pollIntervalMs'] ?? 5000,
      supportsAudio: json['supportsAudio'] ?? true,
      supportsVideo: json['supportsVideo'] ?? true,
      livekit: json['livekit'] != null
          ? LiveKitConfig.fromJson(Map<String, dynamic>.from(json['livekit']))
          : null,
    );
  }
}

class LiveKitConfig {
  final String url;

  const LiveKitConfig({required this.url});

  factory LiveKitConfig.fromJson(Map<String, dynamic> json) {
    return LiveKitConfig(url: json['url']);
  }
}
