import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/call_config_model.dart';

void main() {
  group('CallConfig', () {
    test('fromJson applies defaults when fields are missing', () {
      final config = CallConfig.fromJson({});

      expect(config.enabled, isFalse);
      expect(config.provider, 'none');
      expect(config.pollIntervalMs, 5000);
      expect(config.supportsAudio, isTrue);
      expect(config.supportsVideo, isTrue);
      expect(config.livekit, isNull);
    });

    test('fromJson parses livekit config', () {
      final config = CallConfig.fromJson({
        'enabled': true,
        'provider': 'livekit',
        'pollIntervalMs': 3000,
        'supportsAudio': false,
        'supportsVideo': true,
        'livekit': {'url': 'wss://livekit.test'},
      });

      expect(config.enabled, isTrue);
      expect(config.provider, 'livekit');
      expect(config.pollIntervalMs, 3000);
      expect(config.supportsAudio, isFalse);
      expect(config.supportsVideo, isTrue);
      expect(config.livekit?.url, 'wss://livekit.test');
    });

    test('usesLiveKit requires enabled provider and config', () {
      final livekitConfig = CallConfig.fromJson({
        'enabled': true,
        'provider': 'livekit',
        'livekit': {'url': 'wss://livekit.test'},
      });
      final disabled = CallConfig.fromJson({
        'enabled': false,
        'provider': 'livekit',
        'livekit': {'url': 'wss://livekit.test'},
      });
      final wrongProvider = CallConfig.fromJson({
        'enabled': true,
        'provider': 'none',
        'livekit': {'url': 'wss://livekit.test'},
      });
      final missingConfig = CallConfig.fromJson({
        'enabled': true,
        'provider': 'livekit',
      });

      expect(livekitConfig.usesLiveKit, isTrue);
      expect(disabled.usesLiveKit, isFalse);
      expect(wrongProvider.usesLiveKit, isFalse);
      expect(missingConfig.usesLiveKit, isFalse);
    });
  });
}
