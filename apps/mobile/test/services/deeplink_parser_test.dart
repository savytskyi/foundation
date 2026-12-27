import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/services/deeplink_parser.dart';

void main() {
  test('getInitialUri returns null when unavailable', () async {
    final parser = DeeplinkParser();
    final uri = await parser.getInitialUri();

    expect(uri, isNull);
  });

  test('onLink exposes a Uri stream', () {
    final parser = DeeplinkParser();
    final stream = parser.onLink();

    expect(stream, isA<Stream<Uri>>());
  });

  test('parseDeeplinkToRoute returns null for unsupported schemes', () {
    final parser = DeeplinkParser();
    final result = parser.parseDeeplinkToRoute(
      Uri.parse('mailto:support@example.com'),
    );

    expect(result, isNull);
  });

  test('parseDeeplinkToRoute maps HTTPS app links', () {
    final parser = DeeplinkParser(webHost: 'app.example.com');
    final result = parser.parseDeeplinkToRoute(
      Uri.parse('https://app.example.com/auth/reset-password/uid/token'),
    );

    expect(result, '/auth/reset-password/uid/token');
  });

  test('parseDeeplinkToRoute maps declared HTTPS email verification links', () {
    final parser = DeeplinkParser(webHost: 'app.example.com');
    final result = parser.parseDeeplinkToRoute(
      Uri.parse('https://app.example.com/api/auth/verify-email?token=abc123'),
    );

    expect(result, '/auth/verify-email?token=abc123');
  });

  test('parseDeeplinkToRoute maps legacy app email verification links', () {
    final parser = DeeplinkParser(webHost: 'app.example.com');
    final result = parser.parseDeeplinkToRoute(
      Uri.parse('https://app.example.com/home/verify-email?token=abc123'),
    );

    expect(result, '/auth/verify-email?token=abc123');
  });

  test('parseDeeplinkToRoute maps host and path routes', () {
    final parser = DeeplinkParser();
    final result = parser.parseDeeplinkToRoute(
      Uri.parse('template.deeplink://home/profile'),
    );

    expect(result, '/home/profile');
  });

  test('parseDeeplinkToRoute maps short routes', () {
    final parser = DeeplinkParser();
    final result = parser.parseDeeplinkToRoute(
      Uri.parse('template.deeplink://profile'),
    );

    expect(result, '/home/profile');
  });

  test('parseDeeplinkToRoute uses path when host is empty', () {
    final parser = DeeplinkParser();
    final result = parser.parseDeeplinkToRoute(
      Uri.parse('template.deeplink:///home/chat'),
    );

    expect(result, '/home/chat');
  });

  test('parseDeeplinkToRoute falls back to /home for empty path', () {
    final parser = DeeplinkParser();
    final result = parser.parseDeeplinkToRoute(
      Uri.parse('template.deeplink://localhost'),
    );

    expect(result, '/home');
  });

  test('parseDeeplinkToRoute preserves query parameters', () {
    final parser = DeeplinkParser();
    final result = parser.parseDeeplinkToRoute(
      Uri.parse('template.deeplink://home/payments?source=push'),
    );

    expect(result, '/home/payments?source=push');
  });

  test('ignores links to other hosts, schemes and pages', () {
    final parser = DeeplinkParser(webHost: 'app.example.com');
    for (final link in [
      'https://attacker.example/auth/reset-password/uid/token',
      'http://app.example.com/home',
      'https://app.example.com/call',
      'https://app.example.com/home/delete-account',
      'template.deeplink://call',
      'template.deeplink://home/profile/../../call',
      'other://home/profile',
    ]) {
      expect(
        parser.parseDeeplinkToRoute(Uri.parse(link)),
        isNull,
        reason: link,
      );
    }
  });

  test('without a configured host no web link opens the app', () {
    final link = Uri.parse('https://app.example.com/home');
    expect(DeeplinkParser().parseDeeplinkToRoute(link), isNull);
  });

  test('accepts only known paths from push notifications', () {
    final parser = DeeplinkParser();
    expect(parser.parseRoute('/home/store'), '/home/store');
    expect(parser.parseRoute('/actions'), '/actions');
    expect(parser.parseRoute('https://attacker.example/home'), isNull);
    expect(parser.parseRoute('//attacker.example/home'), isNull);
    expect(parser.parseRoute('/call'), isNull);
    expect(parser.parseRoute('%%%'), isNull);
  });
}
