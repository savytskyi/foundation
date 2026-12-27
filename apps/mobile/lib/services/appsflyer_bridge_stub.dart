typedef AppsflyerPayloadCallback =
    Future<void> Function(Map<String, dynamic> payload);
typedef AppsflyerIdCallback = Future<void> Function(String id);

bool get isAppsflyerConfigured => false;

Future<void> initializeAppsflyer({
  required AppsflyerPayloadCallback onConversionData,
  required AppsflyerPayloadCallback onDeepLinkData,
  required AppsflyerIdCallback onAppsflyerId,
}) async {}

void stopAppsflyer() {}

Future<void> logAppsflyerEvent(
  String eventName,
  Map<String, Object?> properties,
) async {}
