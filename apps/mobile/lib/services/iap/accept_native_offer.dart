import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:in_app_purchase/in_app_purchase.dart';

Future<String?> acceptNativeOffer(
  ApiClient api, {
  required String catalogId,
  required String storeSku,
  required bool subscription,
  required int? revision,
  ProductDetails? displayedOffer,
}) async {
  // Catalogs from before offer revisions used the store dialog for confirmation.
  if (revision == null) return null;
  final response = expectMap(
    await api.post(
      '/api/subscriptions/accept-iap-offer',
      data: {
        'provider': PlatformHelper.isAndroid ? 'GOOGLE' : 'APPLE',
        'kind': subscription ? 'SUBSCRIPTION' : 'PRODUCT',
        'catalogId': catalogId,
        'storeSku': storeSku,
        'offerRevision': revision,
        if (displayedOffer != null)
          'displayedPrice': {
            'label': displayedOffer.price,
            'currency': displayedOffer.currencyCode,
          },
      },
    ),
  );
  final id = response['attemptId'];
  if (id is! String || id.isEmpty) throw const ApiException.unexpectedAnswer();
  return id;
}
