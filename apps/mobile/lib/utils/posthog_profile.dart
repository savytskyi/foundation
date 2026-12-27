/// No name, e-mail address or phone number: the user id is enough.
Map<String, Object> buildPostHogUserProperties({
  required Map<String, Object> attributionProperties,
  required bool isPremium,
}) {
  return <String, Object>{
    'is_premium': isPremium,
    ..._pickProperties(attributionProperties, const [
      'landing_path',
      'latest_landing_path',
      'gclid',
      'latest_gclid',
      'fbclid',
      'latest_fbclid',
      'msclkid',
      'latest_msclkid',
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_content',
      'utm_term',
      'appsflyer_id',
      'appsflyer_media_source',
      'appsflyer_campaign',
    ]),
  };
}

Map<String, Object> buildPostHogSetOnceProperties(
  Map<String, Object> attributionProperties,
) {
  return _pickProperties(attributionProperties, const [
    '\$initial_landing_path',
    '\$initial_gclid',
    'initial_gclid',
    'initial_fbclid',
    'initial_msclkid',
    'initial_utm_source',
    'initial_utm_medium',
    'initial_utm_campaign',
    'initial_utm_content',
    'initial_utm_term',
  ]);
}

Map<String, Object> _pickProperties(
  Map<String, Object> source,
  List<String> keys,
) {
  return Map<String, Object>.fromEntries(
    keys.where(source.containsKey).map((key) => MapEntry(key, source[key]!)),
  );
}
