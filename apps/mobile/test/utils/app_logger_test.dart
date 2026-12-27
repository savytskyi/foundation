import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:sentry_flutter/sentry_flutter.dart' show Sentry, SentryEvent;

void main() {
  group('AppLogger', () {
    test('logs messages in debug mode', () {
      final messages = <String>[];
      final originalDebugPrint = debugPrint;
      debugPrint = (message, {wrapWidth}) {
        if (message != null) {
          messages.add(message);
        }
      };
      addTearDown(() {
        debugPrint = originalDebugPrint;
      });

      AppLogger.logError('TestContext', 'boom');
      AppLogger.logDebug('TestContext', message: 'debug');
      AppLogger.logSuccess('TestContext', message: 'ok');

      expect(messages.any((msg) => msg.contains('TestContext')), isTrue);
      expect(messages.any((msg) => msg.contains('boom')), isTrue);
      expect(messages.any((msg) => msg.contains('debug')), isTrue);
      expect(messages.any((msg) => msg.contains('ok')), isTrue);
    });

    test('logError tags Sentry events with the logger context', () async {
      SentryEvent? capturedEvent;
      await Sentry.init((options) {
        options.dsn = 'https://public@example.com/1';
        options.beforeSend = (event, hint) {
          capturedEvent = event;
          return null;
        };
      });

      try {
        AppLogger.logError('TaggedContext', StateError('boom'));
        await pumpEventQueue();

        expect(
          capturedEvent?.tags,
          containsPair('app.context', 'TaggedContext'),
        );
      } finally {
        await Sentry.close();
      }
    });
  });
}
