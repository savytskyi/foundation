import 'package:flutter/foundation.dart';
import 'package:flutter_app/config/app_config.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  tearDown(() => debugDefaultTargetPlatformOverride = null);

  test('development builds use a backend on this computer', () {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    expect(resolveApiBaseUrl(''), 'http://10.0.2.2:3000');
    debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
    expect(resolveApiBaseUrl(' '), 'http://localhost:3000');
    expect(
      resolveApiBaseUrl('http://192.168.1.5:3000/'),
      'http://192.168.1.5:3000',
    );
  });

  test('release builds accept only an https server', () {
    expect(
      resolveApiBaseUrl('https://api.example.com/', isRelease: true),
      'https://api.example.com',
    );
    for (final value in [
      '',
      'http://api.example.com',
      'api.example.com',
      'https://',
      'https://user:password@api.example.com',
      'https://api.example.com?x=1',
      'ftp://api.example.com',
    ]) {
      expect(
        () => resolveApiBaseUrl(value, isRelease: true),
        throwsStateError,
        reason: value,
      );
    }
  });
}
