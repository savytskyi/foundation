import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/utils/posthog_profile.dart';

void main() {
  group('PostHog profile helpers', () {
    test('builds consistent user and set-once properties', () {
      final attributionProperties = <String, Object>{
        'landing_path': '/pricing',
        'latest_landing_path': '/pricing',
        'gclid': 'gclid-latest',
        'latest_gclid': 'gclid-latest',
        '\$initial_gclid': 'gclid-initial',
        'initial_gclid': 'gclid-initial-current-key',
        'utm_source': 'google',
        'utm_medium': 'cpc',
        'utm_campaign': 'launch',
        'utm_content': 'hero',
        'utm_term': 'template',
        'initial_utm_source': 'google',
        'initial_utm_medium': 'cpc',
        'initial_utm_campaign': 'launch',
        'initial_utm_content': 'hero',
        'initial_utm_term': 'template',
      };

      expect(
        buildPostHogUserProperties(
          attributionProperties: attributionProperties,
          isPremium: true,
        ),
        {
          'is_premium': true,
          'landing_path': '/pricing',
          'latest_landing_path': '/pricing',
          'gclid': 'gclid-latest',
          'latest_gclid': 'gclid-latest',
          'utm_source': 'google',
          'utm_medium': 'cpc',
          'utm_campaign': 'launch',
          'utm_content': 'hero',
          'utm_term': 'template',
        },
      );

      expect(buildPostHogSetOnceProperties(attributionProperties), {
        '\$initial_gclid': 'gclid-initial',
        'initial_gclid': 'gclid-initial-current-key',
        'initial_utm_source': 'google',
        'initial_utm_medium': 'cpc',
        'initial_utm_campaign': 'launch',
        'initial_utm_content': 'hero',
        'initial_utm_term': 'template',
      });
    });
  });
}
