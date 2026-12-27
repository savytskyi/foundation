import 'dart:convert';

import 'package:flutter_app/utils/sentry_options.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sentry_flutter/sentry_flutter.dart';

void main() {
  final options = SentryFlutterOptions();
  configureSentry(options, ' https://public@example.com/1 ');

  test('collects errors only', () {
    expect(options.dsn, 'https://public@example.com/1');
    expect(options.sendDefaultPii, isFalse);
    expect(options.enableAutoSessionTracking, isFalse);
    expect(options.isTracingEnabled(), isFalse);
    expect(options.attachScreenshot, isFalse);
    expect(options.enablePrintBreadcrumbs, isFalse);
    expect(options.enableAutoNativeBreadcrumbs, isFalse);
  });

  test('reports carry no user, token, query or address', () async {
    final event = SentryEvent(
      user: SentryUser(id: 'u1', email: 'ann@example.com'),
      message: SentryMessage('Mail to ann@example.com or +15551234567 failed'),
      tags: {
        'app.context': 'POST /api/auth/password-reset/confirm/uid-1/secret-1',
      },
      exceptions: [
        SentryException(
          type: 'StateError',
          value:
              'GET https://api.test/api/auth/verify-email?token=secret-2 '
              'template://auth/reset-password/uid-1/secret-3 eyJh.eyJz.sig-4',
          stackTrace: SentryStackTrace(
            frames: [SentryStackFrame(function: 'login', lineNo: 7)],
          ),
        ),
      ],
      breadcrumbs: [
        Breadcrumb(message: '/auth/verify-phone?phone=%2B1555&name=Ann'),
      ],
    );

    final sent = await options.beforeSend!(event, Hint());
    final json = jsonEncode(sent!.toJson());
    for (final secret in ['ann', 'Ann', '555', 'secret', 'sig-4', 'uid-1']) {
      expect(json, isNot(contains(secret)));
    }
    expect(sent.user, isNull);
    expect(sent.eventId, event.eventId);
    expect(sent.exceptions!.single.type, 'StateError');
    expect(sent.exceptions!.single.stackTrace!.frames.single.lineNo, 7);
    expect(json, contains('https://api.test/api/auth/verify-email'));
  });

  test('breadcrumbs are cleaned when they are recorded', () {
    final crumb = options.beforeBreadcrumb!(
      Breadcrumb(
        category: 'navigation',
        data: {
          'to': '/auth/reset-password/uid-1/secret',
          'url': 'https://api.test/x?email=ann%40example.com',
        },
      ),
      Hint(),
    )!;
    expect(crumb.category, 'navigation');
    expect(crumb.data, {
      'to': '/auth/reset-password/[token]',
      'url': 'https://api.test/x',
    });
  });

  test('ordinary text stays readable', () {
    const text = 'Null check failed at package:flutter_app/main.dart:12:3';
    expect(scrubText(text), text);
  });
}
