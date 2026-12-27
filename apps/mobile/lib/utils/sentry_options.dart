import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:sentry_flutter/sentry_flutter.dart';

/// Error reports are part of running the service, so they do not wait for
/// consent. In return they say nothing about who the user is.
void configureSentry(SentryFlutterOptions options, String dsn) {
  options
    ..dsn = dsn.trim()
    ..environment = kDebugMode ? 'development' : 'production'
    ..sendDefaultPii = false
    ..enableAutoSessionTracking = false
    ..tracesSampleRate = null
    ..enableAutoPerformanceTracing = false
    ..enableUserInteractionTracing = false
    ..enableUserInteractionBreadcrumbs = false
    ..enablePrintBreadcrumbs = false
    // The native SDKs would record the URLs of requests.
    ..enableAutoNativeBreadcrumbs = false
    ..attachScreenshot = false
    ..beforeSend = _beforeSend
    ..beforeBreadcrumb = _beforeBreadcrumb;
}

SentryEvent? _beforeSend(SentryEvent event, Hint hint) {
  try {
    return SentryEvent.fromJson(
      _scrub(event.toJson()..remove('user')) as Map<String, dynamic>,
    );
  } catch (_) {
    return null; // Rather no report than one that was not cleaned.
  }
}

Breadcrumb? _beforeBreadcrumb(Breadcrumb? breadcrumb, Hint hint) {
  if (breadcrumb == null) return null;
  try {
    return Breadcrumb.fromJson(
      _scrub(breadcrumb.toJson()) as Map<String, dynamic>,
    );
  } catch (_) {
    return null;
  }
}

Object? _scrub(Object? value) => switch (value) {
  String() => scrubText(value),
  Map() => <String, dynamic>{
    for (final entry in value.entries) '${entry.key}': _scrub(entry.value),
  },
  List() => [for (final item in value) _scrub(item)],
  _ => value,
};

final _urlQuery = RegExp(r'''(/[^\s?#"'<>]*)[?#][^\s"'<>)]*''');
final _tokenPath = RegExp(
  r'''((?:reset-password|password-reset/confirm|verify-email)/)[^\s"'<>)]+''',
);
final _jwt = RegExp(r'\beyJ[\w-]+\.[\w-]+\.[\w-]*');
final _email = RegExp(r'''[^\s@<>()"'=:,;/]+(?:@|%40)[\w-]+(?:\.[\w-]+)+''');
final _phone = RegExp(r'\+\d{8,15}\b');

/// Removes URL queries, one-time tokens, e-mail addresses and phone numbers.
String scrubText(String text) => text
    .replaceAllMapped(_urlQuery, (match) => match[1]!)
    .replaceAllMapped(_tokenPath, (match) => '${match[1]}[token]')
    .replaceAll(_jwt, '[token]')
    .replaceAll(_email, '[email]')
    .replaceAll(_phone, '[phone]');
