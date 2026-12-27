import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/config/app_constants.dart';

void main() {
  test('a build without settings contacts no third party', () {
    expect([
      APIKeys.sentryDsn,
      APIKeys.googleWebClientId,
      APIKeys.facebookAppId,
      APIKeys.appleSIWAServiceId,
      APIKeys.appleSIWARedirectURI,
      APIKeys.mixpanelToken,
      APIKeys.posthogApiKey,
      APIKeys.appsFlyerDevKey,
      APIKeys.appsFlyerAppleAppId,
    ], everyElement(isEmpty));
  });

  test('Facebook Graph API version is centralized', () {
    expect(AppConstants.facebookGraphApiVersion, 'v25.0');
  });

  test('Stripe publishable key has no test-key default', () {
    expect(APIKeys.stripePublishableKey, isEmpty);
  });
}
