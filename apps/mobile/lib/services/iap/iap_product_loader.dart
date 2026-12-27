// lib/services/iap/iap_product_loader.dart
import 'package:flutter_app/services/iap/iap_core.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:in_app_purchase/in_app_purchase.dart';

class IAPProductLoader {
  static final IAPProductLoader _instance = IAPProductLoader._internal();
  factory IAPProductLoader() => _instance;
  IAPProductLoader._internal();

  final IAPCore _core = IAPCore();
  Future<List<ProductDetails>> loadProducts(Set<String> productIds) async {
    if (!_core.isAvailable || !_core.isInitialized) return [];

    final ProductDetailsResponse response = await _core.inAppPurchase
        .queryProductDetails(productIds);

    if (response.notFoundIDs.isNotEmpty) {
      AppLogger.logDebug('Products not found: ${response.notFoundIDs}');
    }

    AppLogger.logDebug('Loaded ${response.productDetails.length} products');
    return List<ProductDetails>.unmodifiable(response.productDetails);
  }
}
