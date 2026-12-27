// lib/models/product_model.dart
import 'package:flutter_app/utils/currency.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:in_app_purchase/in_app_purchase.dart';

class Product {
  final String id;
  final int? offerRevision;
  final bool isOwned;
  final String name;
  final String description;
  final int priceCents;
  final String currency;
  final bool isConsumable;
  final int value; // Generic value - credits, feature flags, etc.
  final Map<String, dynamic>? metadata; // Additional product-specific data
  final String? appleProductId;
  final String? googleProductId;
  final String? stripeProductId;
  final ProductDetails? iapProductDetails;
  final bool stripeCheckoutAvailable;
  bool get canPurchase => iapProductDetails != null || stripeCheckoutAvailable;

  String? get iapProductId =>
      PlatformHelper.isAndroid ? googleProductId : appleProductId;

  Product({
    required this.id,
    this.offerRevision,
    this.isOwned = false,
    required this.name,
    required this.description,
    required this.priceCents,
    required this.currency,
    required this.isConsumable,
    required this.value,
    this.metadata,
    this.appleProductId,
    this.googleProductId,
    this.stripeProductId,
    this.iapProductDetails,
    this.stripeCheckoutAvailable = false,
  });

  factory Product.fromJson(Map<String, dynamic> json) {
    return Product(
      offerRevision: json['offerRevision'] as int?,
      isOwned: json['isOwned'] == true,
      id: json['id'],
      name: json['name'],
      description: json['description'] ?? '',
      priceCents: json['priceCents'] ?? 0,
      currency: json['currency'] ?? 'USD',
      isConsumable: json['isConsumable'] ?? true,
      value: json['value'] ?? 0,
      metadata: json['metadata'],
      appleProductId: json['appleProductId'],
      googleProductId: json['googleProductId'],
      stripeProductId: json['stripeProductId'],
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      if (offerRevision != null) 'offerRevision': offerRevision,
      if (isOwned) 'isOwned': isOwned,
      'name': name,
      'description': description,
      'priceCents': priceCents,
      'currency': currency,
      'isConsumable': isConsumable,
      'value': value,
      'metadata': metadata,
      'appleProductId': appleProductId,
      'googleProductId': googleProductId,
      'stripeProductId': stripeProductId,
    };
  }

  // Create a copy with IAP product details
  Product copyWithIAPDetails(
    ProductDetails? productDetails, {
    bool stripeCheckoutAvailable = false,
  }) {
    return Product(
      id: id,
      offerRevision: offerRevision,
      isOwned: isOwned,
      name: name,
      description: description,
      priceCents: priceCents,
      currency: currency,
      isConsumable: isConsumable,
      value: value,
      metadata: metadata,
      appleProductId: appleProductId,
      googleProductId: googleProductId,
      stripeProductId: stripeProductId,
      iapProductDetails: productDetails,
      stripeCheckoutAvailable: stripeCheckoutAvailable,
    );
  }

  // Convenience getters
  double get price => amountFromSmallestUnit(priceCents, currency);

  String get formattedPrice {
    return formatPrice(priceCents, currency);
  }

  // Get localized price if available from IAP
  String get displayPrice {
    if (iapProductDetails != null) {
      return iapProductDetails!.price;
    }
    return formattedPrice;
  }

  // Helper methods for common product types
  String? get purchaseEffect {
    final explicit = metadata?['purchaseEffect'];
    return explicit is Map
        ? explicit['kind']?.toString()
        : metadata?['type']?.toString();
  }

  bool get isCreditsProduct => purchaseEffect == 'credits';
  bool get isPremiumPackProduct => purchaseEffect == 'premium_pack';

  // For credits products, value represents credit amount
  int get creditAmount => isCreditsProduct ? value : 0;
}
