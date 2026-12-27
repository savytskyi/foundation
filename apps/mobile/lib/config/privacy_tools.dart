import 'package:flutter_app/services/attribution_service.dart';
import 'package:flutter_app/services/consent_service.dart';
import 'package:flutter_app/utils/app_analytics.dart';
import 'package:flutter_app/utils/app_logger.dart';

void configurePrivacyTools() {
  ConsentService().configureTools(
    isAvailable: () => AppAnalytics().isConfigured,
    apply: () async {
      try {
        await AttributionService().applyConsent();
      } catch (error) {
        AppLogger.logError('PrivacyTools.attribution', error);
      }
      try {
        await AppAnalytics().applyConsent();
      } catch (error) {
        AppLogger.logError('PrivacyTools.analytics', error);
      }
    },
  );
}
