import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/chat_config_model.dart';

void main() {
  group('ChatConfig', () {
    test('parses simple config', () {
      final config = ChatConfig.fromJson({
        'provider': 'simple',
        'pollIntervalMs': 4000,
      });

      expect(config.provider, 'simple');
      expect(config.pollIntervalMs, 4000);
      expect(config.pubnub, isNull);
      expect(config.usesPubNub, isFalse);
    });

    test('parses pubnub config and marks usesPubNub true', () {
      final config = ChatConfig.fromJson({
        'provider': 'pubnub',
        'pollIntervalMs': 5000,
        'pubnub': {
          'subscribeKey': 'sub-key',
          'uuid': 'user-1',
          'authKey': 'pam-token',
          'origin': 'https://ps.pndsn.com',
        },
      });

      expect(config.provider, 'pubnub');
      expect(config.pubnub?.subscribeKey, 'sub-key');
      expect(config.pubnub?.uuid, 'user-1');
      expect(config.pubnub?.authKey, 'pam-token');
      expect(config.pubnub?.origin, 'https://ps.pndsn.com');
      expect(config.usesPubNub, isTrue);
    });

    test('does not use pubnub without an auth key', () {
      final config = ChatConfig.fromJson({
        'provider': 'pubnub',
        'pollIntervalMs': 5000,
        'pubnub': {'subscribeKey': 'sub-key', 'uuid': 'user-1'},
      });

      expect(config.pubnub?.authKey, isEmpty);
      expect(config.usesPubNub, isFalse);
    });

    test('does not use pubnub when required pubnub fields are blank', () {
      final config = ChatConfig.fromJson({
        'provider': 'pubnub',
        'pollIntervalMs': 5000,
        'pubnub': {
          'subscribeKey': '',
          'uuid': 'user-1',
          'authKey': 'pam-token',
        },
      });

      expect(config.usesPubNub, isFalse);
    });
  });
}
