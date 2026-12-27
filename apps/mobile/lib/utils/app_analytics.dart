import 'dart:async';

import 'package:facebook_app_events/facebook_app_events.dart'
    show FacebookAppEvents;
import 'package:firebase_core/firebase_core.dart' show Firebase;
import 'package:firebase_analytics/firebase_analytics.dart'
    show FirebaseAnalytics;
import 'package:flutter/foundation.dart'
    show kDebugMode, kIsWeb, visibleForTesting;
import 'package:flutter_app/config/app_constants.dart';
import 'package:flutter_app/firebase_options.dart';
import 'package:flutter_app/services/appsflyer_bridge.dart';
import 'package:flutter_app/services/attribution_service.dart';
import 'package:flutter_app/services/consent_service.dart';
import 'package:flutter_app/utils/posthog_profile.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_app/utils/currency.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:mixpanel_flutter/mixpanel_flutter.dart' show Mixpanel;
import 'package:posthog_flutter/posthog_flutter.dart'
    show Posthog, PostHogConfig, PostHogPersonProfiles;
import 'package:sentry_flutter/sentry_flutter.dart' show Sentry;

/// The optional analytics and marketing tools. [ConsentService] decides which
/// may run. Analytics: PostHog, Mixpanel and Firebase Analytics. Marketing:
/// Facebook App Events, AppsFlyer and the ad signals of Firebase.
class AppAnalytics {
  static final AppAnalytics _singleton = AppAnalytics._internal();
  final facebookAppEvents = FacebookAppEvents();
  Mixpanel? mixpanel;
  final Set<String> _adminUserIds = {};
  String? _currentUserId;

  /// What runs now. Null until the first [applyConsent].
  bool? _analyticsRuns;
  bool? _marketingRuns;
  bool _isPostHogSetUp = false;
  bool _isPremium = false;
  bool? _debugModeOverride;
  String? _posthogApiKeyOverride;
  String? _posthogHostOverride;
  bool? _facebookOverride;

  factory AppAnalytics() {
    return _singleton;
  }

  AppAnalytics._internal();

  bool get _usesPostHog =>
      (_posthogApiKeyOverride ?? APIKeys.posthogApiKey).trim().isNotEmpty;
  bool get _usesFacebook =>
      PlatformHelper.isMobile &&
      (_facebookOverride ?? APIKeys.facebookAppId.isNotEmpty);
  bool get _usesMixpanel =>
      APIKeys.mixpanelToken.isNotEmpty && (kIsWeb || PlatformHelper.isMobile);

  /// Whether this build has any tool that needs consent.
  bool get isConfigured =>
      _usesPostHog ||
      _usesFacebook ||
      _usesMixpanel ||
      isAppsflyerConfigured ||
      FirebaseConfig.currentPlatform != null;

  bool get _mayAnalyze => ConsentService().analytics;
  bool get _mayMarket => ConsentService().marketing;

  bool get _isDebugMode => _debugModeOverride ?? kDebugMode;

  @visibleForTesting
  void setDebugModeOverrideForTests(bool? value) {
    _debugModeOverride = value;
  }

  @visibleForTesting
  void setPostHogConfigOverrideForTests({String? apiKey, String? host}) {
    _posthogApiKeyOverride = apiKey;
    _posthogHostOverride = host;
  }

  @visibleForTesting
  void setFacebookOverrideForTests(bool? value) {
    _facebookOverride = value;
  }

  @visibleForTesting
  void resetForTests() {
    _adminUserIds.clear();
    _currentUserId = null;
    _analyticsRuns = null;
    _marketingRuns = null;
    _isPostHogSetUp = false;
    _isPremium = false;
    _debugModeOverride = null;
    _posthogApiKeyOverride = null;
    _posthogHostOverride = null;
    _facebookOverride = null;
    mixpanel = null;
  }

  /// Starts the tools the user agreed to and stops the others.
  Future<void> applyConsent() async {
    final mayAnalyze = _mayAnalyze;
    final mayMarket = _mayMarket;
    if (mayAnalyze == _analyticsRuns && mayMarket == _marketingRuns) return;

    if (mayAnalyze != _analyticsRuns) {
      // Older versions tracked without asking. Do not continue their identity.
      final isNewConsent = _analyticsRuns == false;
      final hasRun = _analyticsRuns ?? false;
      _analyticsRuns = mayAnalyze;
      if (mayAnalyze) {
        await _startAnalytics(isNewConsent: isNewConsent);
      } else {
        await _stopAnalytics(hasRun: hasRun);
      }
    }
    if (mayAnalyze || !kIsWeb) {
      await _runFirebaseCall(
        'AppAnalytics.setConsent',
        () => FirebaseAnalytics.instance.setConsent(
          analyticsStorageConsentGranted: mayAnalyze,
          adStorageConsentGranted: mayMarket,
          adUserDataConsentGranted: mayMarket,
          adPersonalizationSignalsConsentGranted: mayMarket,
        ),
      );
    }
    if (mayMarket != _marketingRuns) {
      _marketingRuns = mayMarket;
      if (_usesFacebook) {
        await _guard('facebook', () async {
          // Older versions stored the e-mail address, name and phone number.
          await facebookAppEvents.clearUserData();
          if (!mayMarket) await facebookAppEvents.clearUserID();
        });
      }
    }
    _identify();
  }

  Future<void> _startAnalytics({required bool isNewConsent}) async {
    await _guard('mixpanel', () async {
      if (mixpanel == null) await initMixpanel();
      if (await mixpanel?.hasOptedOutTracking() ?? false) {
        mixpanel?.optInTracking();
      }
      if (isNewConsent) await mixpanel?.reset();
    });
    if (_usesPostHog) {
      await _guard('posthog', () async {
        if (!_isPostHogSetUp) {
          await Posthog().setup(
            PostHogConfig(
                (_posthogApiKeyOverride ?? APIKeys.posthogApiKey).trim(),
              )
              ..host = _posthogHostOverride ?? APIKeys.posthogHost
              ..personProfiles = PostHogPersonProfiles.always
              ..captureApplicationLifecycleEvents = true
              ..debug = _isDebugMode,
          );
          _isPostHogSetUp = true;
        }
        // The SDK remembers an opt-out.
        await Posthog().enable();
        if (isNewConsent) await Posthog().reset();
      });
    }
    await _runFirebaseCall(
      'AppAnalytics.start',
      () => FirebaseAnalytics.instance.setAnalyticsCollectionEnabled(true),
    );
  }

  Future<void> _stopAnalytics({required bool hasRun}) async {
    await _guard('mixpanel', () async {
      // In this order: a reset sends what is still waiting.
      mixpanel?.optOutTracking();
      await mixpanel?.reset();
    });
    if (_isPostHogSetUp) {
      await _guard('posthog', () async {
        await Posthog().disable();
        await Posthog().reset();
      });
    }
    // On the web, the first use would start Firebase Analytics.
    if (kIsWeb && !hasRun) return;
    await _runFirebaseCall(
      'AppAnalytics.stop',
      () => FirebaseAnalytics.instance.setAnalyticsCollectionEnabled(false),
    );
    await _resetFirebase();
  }

  Future<void> _resetFirebase() async {
    await _runFirebaseCall(
      'AppAnalytics.reset',
      () => FirebaseAnalytics.instance.setUserId(id: null),
    );
    if (kIsWeb) return; // Not supported there.
    await _runFirebaseCall(
      'AppAnalytics.reset',
      () => FirebaseAnalytics.instance.resetAnalyticsData(),
    );
  }

  /// No tool may keep another one from being stopped.
  Future<void> _guard(String tool, Future<void> Function() action) async {
    try {
      await action();
    } catch (e) {
      AppLogger.logError('AppAnalytics.$tool', e);
    }
  }

  /// Forgets the user. The next one gets new ids.
  Future<void> logout() async {
    _currentUserId = null;
    _isPremium = false;
    if (_analyticsRuns ?? false) {
      await _guard('mixpanel', () async => mixpanel?.reset());
      if (_usesPostHog) await _guard('posthog', () => Posthog().reset());
      await _resetFirebase();
    }
    if (_usesFacebook && (_marketingRuns ?? false)) {
      await _guard('facebook', () async {
        await facebookAppEvents.clearUserID();
        await facebookAppEvents.clearUserData();
      });
    }
  }

  void setAdminUserIds(Iterable<String> ids) {
    _adminUserIds
      ..clear()
      ..addAll(ids.where((id) => id.trim().isNotEmpty));
  }

  bool disableTracking() {
    if (_isDebugMode) {
      return true;
    }
    if (_currentUserId != null && _adminUserIds.contains(_currentUserId)) {
      return true;
    }
    return false;
  }

  Map<String, Object> _buildEventProperties(Map<String, Object>? properties) {
    return {
      ...AttributionService().analyticsProperties,
      if (properties != null) ...properties,
      'platform': PlatformHelper.platform,
    };
  }

  void _setFirebaseUserProperty(String name, String? value) {
    unawaited(
      _runFirebaseCall(
        'AppAnalytics._setFirebaseUserProperty',
        () => FirebaseAnalytics.instance.setUserProperty(
          name: name,
          value: value,
        ),
      ),
    );
  }

  Future<void> _runFirebaseCall(
    String context,
    Future<void> Function() operation,
  ) async {
    if (Firebase.apps.isEmpty) return;
    try {
      await operation();
    } catch (e) {
      AppLogger.logError(context, e);
    }
  }

  void track(String eventName, {Map<String, Object>? properties}) {
    if (disableTracking()) {
      return;
    }

    final eventProperties = _buildEventProperties(properties);
    final normalizedEventName = eventName.toLowerCase().replaceAll(' ', '_');

    if (_mayAnalyze) {
      _trackAnalytics(normalizedEventName, eventProperties);
    }
    if (_mayMarket) {
      if (_usesFacebook) {
        facebookAppEvents.logEvent(
          name: normalizedEventName,
          parameters: eventProperties,
        );
      }
      unawaited(
        AttributionService().logAppsflyerEvent(
          normalizedEventName,
          eventProperties,
        ),
      );
    }
  }

  void _trackAnalytics(
    String normalizedEventName,
    Map<String, Object> eventProperties,
  ) {
    mixpanel?.track(normalizedEventName, properties: eventProperties);
    if (normalizedEventName == 'screen_open' &&
        eventProperties['screen'] != null) {
      unawaited(
        _runFirebaseCall(
          'AppAnalytics.track.pageView',
          () => FirebaseAnalytics.instance.logEvent(
            name: 'page_view',
            parameters: eventProperties,
          ),
        ),
      );
      if (_usesPostHog) {
        Posthog().screen(
          screenName: eventProperties['screen']?.toString() ?? 'Unknown Screen',
          properties: eventProperties,
        );
      }
    } else {
      unawaited(
        _runFirebaseCall(
          'AppAnalytics.track.logEvent',
          () => FirebaseAnalytics.instance.logEvent(
            name: normalizedEventName,
            parameters: eventProperties,
          ),
        ),
      );
      if (_usesPostHog) {
        Posthog().capture(
          eventName: normalizedEventName,
          properties: eventProperties,
        );
      }
    }
  }

  Future<void> initMixpanel() async {
    if (_usesMixpanel) {
      mixpanel = await Mixpanel.init(
        APIKeys.mixpanelToken,
        trackAutomaticEvents: true,
      );
      if (APIKeys.mixpanelServerUrl.isNotEmpty) {
        mixpanel?.setServerURL(APIKeys.mixpanelServerUrl);
      }
    }
  }

  /// Only the id. The tools get no e-mail address, phone number or name, and
  /// error reports do not say whose they are.
  void setUser({required String id, bool isPremium = false}) {
    _currentUserId = id;
    _isPremium = isPremium;
    _identify();
  }

  void _identify() {
    final id = _currentUserId;
    if (id == null || disableTracking()) return;
    if (_mayMarket && _usesFacebook) facebookAppEvents.setUserID(id);
    if (!_mayAnalyze) return;

    final attributionProperties = AttributionService().analyticsProperties;
    final currentGclid = attributionProperties['gclid']?.toString();
    final initialGclid = attributionProperties['initial_gclid']?.toString();

    mixpanel?.identify(id);
    mixpanel?.getPeople().set('is_premium', _isPremium);

    if (_usesPostHog) {
      Posthog().identify(
        userId: id,
        userProperties: buildPostHogUserProperties(
          attributionProperties: attributionProperties,
          isPremium: _isPremium,
        ),
        userPropertiesSetOnce: buildPostHogSetOnceProperties(
          attributionProperties,
        ),
      );
    }

    unawaited(
      _runFirebaseCall(
        'AppAnalytics.setUser.setUserId',
        () => FirebaseAnalytics.instance.setUserId(id: id),
      ),
    );
    _setFirebaseUserProperty('gclid', currentGclid);
    _setFirebaseUserProperty('initial_gclid', initialGclid);
    _setFirebaseUserProperty(
      'latest_gclid',
      attributionProperties['latest_gclid']?.toString(),
    );
    _setFirebaseUserProperty(
      'utm_source',
      attributionProperties['utm_source']?.toString(),
    );
    _setFirebaseUserProperty(
      'utm_medium',
      attributionProperties['utm_medium']?.toString(),
    );
    _setFirebaseUserProperty(
      'utm_campaign',
      attributionProperties['utm_campaign']?.toString(),
    );
  }

  void trackAddCard() {
    if (!_mayAnalyze) return;
    unawaited(
      _runFirebaseCall(
        'AppAnalytics.trackAddCard',
        () => FirebaseAnalytics.instance.logAddPaymentInfo(currency: 'USD'),
      ),
    );
  }

  Future<void> trackPurchaseCompleted({
    required String productId,
    required String productName,
    required String purchaseKind,
    required String provider,
    required int priceCents,
    String currency = 'USD',
    String? duration,
    bool? isConsumable,
    int? value,
    String? planId,
    String? subscriptionId,
    String? providerProductId,
  }) async {
    final properties = <String, Object>{
      'product_id': productId,
      'product_name': productName,
      'purchase_kind': purchaseKind,
      'provider': provider,
      'price': amountFromSmallestUnit(priceCents, currency),
      'price_cents': priceCents,
      'currency': currency,
      if (duration != null) 'duration': duration,
      if (isConsumable != null) 'is_consumable': isConsumable,
      if (value != null) 'value': value,
      if (planId != null) 'plan_id': planId,
      if (subscriptionId != null) 'subscription_id': subscriptionId,
      if (providerProductId != null) 'provider_product_id': providerProductId,
    };

    track('purchase_completed', properties: properties);
    if (!_mayAnalyze) return;
    await _runFirebaseCall(
      'AppAnalytics.trackPurchaseCompleted.adsConversion',
      () => FirebaseAnalytics.instance.logEvent(
        name: 'ads_conversion_Purchase_1',
        parameters: {'product_id': productId, 'provider': provider},
      ),
    );
    await _runFirebaseCall(
      'AppAnalytics.trackPurchaseCompleted.purchase',
      () => FirebaseAnalytics.instance.logPurchase(
        currency: currency,
        value: amountFromSmallestUnit(priceCents, currency),
      ),
    );
  }

  void trackLogin(String method) {
    if (_mayAnalyze) {
      unawaited(
        _runFirebaseCall(
          'AppAnalytics.trackLogin',
          () => FirebaseAnalytics.instance.logLogin(loginMethod: method),
        ),
      );
    }
    track('login_success', properties: {'auth_method': method});
  }

  void captureException(dynamic err, dynamic stackTrace) {
    Sentry.captureException(err, stackTrace: stackTrace);
  }
}
