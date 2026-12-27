import 'package:flutter/widgets.dart';
import 'package:google_sign_in_web/web_only.dart' as google;

final _configuration = google.GSIButtonConfiguration(
  type: google.GSIButtonType.standard,
  size: google.GSIButtonSize.large,
  theme: google.GSIButtonTheme.outline,
  text: google.GSIButtonText.continueWith,
  shape: google.GSIButtonShape.pill,
);

Widget renderGoogleButton() =>
    google.renderButton(configuration: _configuration);
