/// What the user agreed to. Everything the app needs to work, sign-in, billing
/// and error reports included, does not depend on it.
class Consent {
  final bool analytics;
  final bool marketing;

  const Consent({this.analytics = false, this.marketing = false});

  /// Null when [json] holds no choice, which counts as "no".
  static Consent? fromJson(Object? json) => json is Map
      ? Consent(
          analytics: json['analytics'] == true,
          marketing: json['marketing'] == true,
        )
      : null;

  Map<String, dynamic> toJson() => {
    'analytics': analytics,
    'marketing': marketing,
  };

  /// Allows only what both allow.
  Consent stricter(Consent other) => Consent(
    analytics: analytics && other.analytics,
    marketing: marketing && other.marketing,
  );

  @override
  bool operator ==(Object other) =>
      other is Consent &&
      other.analytics == analytics &&
      other.marketing == marketing;

  @override
  int get hashCode => Object.hash(analytics, marketing);
}
