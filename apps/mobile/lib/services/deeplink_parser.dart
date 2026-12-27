// lib/services/deeplink_parser.dart
import 'dart:async';
import 'package:app_links/app_links.dart';
import 'package:flutter_app/config/app_config.dart';
import 'package:flutter_app/utils/app_logger.dart' show AppLogger;

/// Turns links and push payloads, which anybody can create, into app routes.
/// Everything that is not listed here is ignored.
class DeeplinkParser {
  final AppLinks _appLinks = AppLinks();
  final String _scheme;
  final String _webHost;

  DeeplinkParser({
    String scheme = AppConfig.deepLinkScheme,
    String webHost = AppConfig.appLinkHost,
  }) : _scheme = scheme.toLowerCase(),
       _webHost = webHost.toLowerCase();

  static const _routes = {
    '/': '/home',
    '/home': '/home',
    '/home/profile': '/home/profile',
    '/home/chat': '/home/chat',
    '/home/subscriptions': '/home/subscriptions',
    '/home/payments': '/home/payments',
    '/home/store': '/home/store',
    '/home/settings/faq': '/home/settings/faq',
    '/home/settings/support': '/home/settings/support',
    '/home/verify-email': '/auth/verify-email',
    '/actions': '/actions',
    '/settings': '/settings',
    '/auth': '/auth',
    '/auth/login': '/auth/login',
    '/auth/signup': '/auth/signup',
    '/auth/forgot-password': '/auth/forgot-password',
    '/auth/verify-email': '/auth/verify-email',
    '/api/auth/verify-email': '/auth/verify-email',

    // Short forms
    '/profile': '/home/profile',
    '/chat': '/home/chat',
    '/subscriptions': '/home/subscriptions',
    '/payments': '/home/payments',
    '/store': '/home/store',
    '/faq': '/home/settings/faq',
  };
  static final _resetPassword = RegExp(r'^/auth/reset-password/[^/]+/[^/]+$');

  static const _billingRoutes = {
    '/home/subscriptions',
    '/home/payments',
    '/home/payments/add',
    '/home/store',
  };

  /// Also covers direct browser URLs, which do not pass through app links.
  static bool isDisabledBillingPath(String path) {
    if (AppConfig.billingEnabled) return false;
    final normalized = _normalizePath(path);
    return _billingRoutes.contains(_routes[normalized] ?? normalized);
  }

  Future<Uri?> getInitialUri() async {
    try {
      return await _appLinks.getInitialLink();
    } catch (e) {
      AppLogger.logError('DeeplinkParser.getInitialUri', e);
      return null;
    }
  }

  Stream<Uri> onLink() {
    return _appLinks.uriLinkStream;
  }

  /// The route for a link that opened the app, or null for a foreign link.
  String? parseDeeplinkToRoute(Uri uri) {
    if (uri.userInfo.isNotEmpty || uri.hasPort) return null;
    final scheme = uri.scheme.toLowerCase();
    final host = uri.host.toLowerCase();
    if (scheme == 'https') {
      if (_webHost.isEmpty || host != _webHost) return null;
      final base = Uri.parse(AppConfig.apiBaseUrl);
      final prefix = _normalizePath(base.path);
      final path = _normalizePath(uri.path);
      return _toRoute(
        base.scheme == scheme &&
                base.host == host &&
                path == '$prefix/api/auth/verify-email'
            ? '/api/auth/verify-email'
            : path,
        uri.queryParameters,
      );
    }
    if (scheme != _scheme) return null;

    // In template.deeplink://home/profile, `home` is the host.
    final hasRouteInHost = host.isNotEmpty && host != 'localhost';
    return _toRoute(
      hasRouteInHost ? '/$host${uri.path}' : uri.path,
      uri.queryParameters,
    );
  }

  /// The route for a path such as `/home/chat` from a push notification.
  String? parseRoute(String route) {
    final uri = Uri.tryParse(route);
    return uri == null || uri.hasScheme || uri.hasAuthority
        ? null
        : _toRoute(uri.path, uri.queryParameters);
  }

  String? _toRoute(String path, Map<String, String> query) {
    final normalized = _normalizePath(path);
    final route =
        _routes[normalized] ??
        (_resetPassword.hasMatch(normalized) ? normalized : null);
    if (route == null ||
        (route == '/home/chat' && !AppConfig.chatEnabled) ||
        isDisabledBillingPath(route)) {
      return null;
    }
    return query.isEmpty
        ? route
        : Uri(path: route, queryParameters: query).toString();
  }

  static String _normalizePath(String path) {
    if (path.isEmpty) return '/';
    return path.length > 1 && path.endsWith('/')
        ? path.substring(0, path.length - 1)
        : path;
  }
}
