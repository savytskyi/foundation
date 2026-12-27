/// Keys used by app versions that kept the session in plain preferences.
/// Read once by `SessionStorage` to migrate it.
class SharedPrefsKeys {
  static const String tokenKey = 'auth_token';
  static const String userKey = 'user_data';
  static const String refreshTokenKey = 'refresh_token_key';
}

/// Public client identifiers. Empty means "not configured", and the feature
/// that needs it is hidden or skipped. Never put secrets here: anybody can
/// read them out of the app.
class APIKeys {
  static const String sentryDsn = String.fromEnvironment('SENTRY_DSN');
  static const String googleWebClientId = String.fromEnvironment(
    'GOOGLE_WEB_CLIENT_ID',
  );
  static const String facebookAppId = String.fromEnvironment('FACEBOOK_APP_ID');

  /// Apple Services ID. Only needed for Apple sign-in on Android and web.
  static const String appleSIWAServiceId = String.fromEnvironment(
    'APPLE_SIWA_SERVICE_ID',
  );
  static const String appleSIWARedirectURI = String.fromEnvironment(
    'APPLE_SIWA_REDIRECT_URI',
  );
  static const String stripePublishableKey = String.fromEnvironment(
    'STRIPE_PUBLISHABLE_KEY',
  );
  static const String mixpanelToken = String.fromEnvironment('MIXPANEL_TOKEN');
  static const String mixpanelServerUrl = String.fromEnvironment(
    'MIXPANEL_SERVER_URL',
  );
  static const String posthogApiKey = String.fromEnvironment('POSTHOG_API_KEY');
  static const String posthogHost = String.fromEnvironment(
    'POSTHOG_HOST',
    defaultValue: 'https://us.i.posthog.com',
  );
  static const String appsFlyerDevKey = String.fromEnvironment(
    'APPSFLYER_DEV_KEY',
  );
  static const String appsFlyerAppleAppId = String.fromEnvironment(
    'APPSFLYER_APPLE_APP_ID',
  );
}

class SubscriptionID {
  static const String annual = "sub.annual";
  static const String monthly = "sub.monthly";
}

class ProductID {
  static const String credits = "credits";
  static const String premiumPack = "premium_pack";
}

class AppConstants {
  static const appName = String.fromEnvironment(
    'APP_NAME',
    defaultValue: 'Flutter SaaS Template',
  );
  static const facebookGraphApiVersion = "v25.0";
}
