import 'package:flutter_app/models/consent_model.dart';
import 'package:flutter_app/services/consent_service.dart';

/// A user who agreed, in a build that has optional tools.
void giveConsent({bool analytics = true, bool marketing = true}) =>
    ConsentService().resetForTests(
      isAvailable: true,
      choice: Consent(analytics: analytics, marketing: marketing),
    );
