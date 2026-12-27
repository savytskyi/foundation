// lib/models/subscription_plan_model.dart
import 'package:flutter_app/utils/currency.dart';
import 'package:flutter_app/utils/platform_helpers.dart' show PlatformHelper;
import 'package:in_app_purchase/in_app_purchase.dart';

class SubscriptionPlan {
  final String id;
  final int? offerRevision;
  final String name;
  final String description;
  final int priceCents;
  final String currency;
  final String interval;
  final int intervalCount;
  final String? stripeProductId;
  final String? stripePriceId;
  final String? appleProductId;
  final String? googleProductId;

  // Instead of getting iapProduct from backend, we'll associate it from our IAP service
  final ProductDetails? iapProductDetails;

  String? get iapProductId =>
      PlatformHelper.isAndroid ? googleProductId : appleProductId;

  SubscriptionPlan({
    required this.id,
    this.offerRevision,
    required this.name,
    required this.description,
    required this.priceCents,
    required this.currency,
    required this.interval,
    this.intervalCount = 1,
    this.stripeProductId,
    this.stripePriceId,
    this.appleProductId,
    this.googleProductId,
    this.iapProductDetails,
  });

  factory SubscriptionPlan.fromJson(Map<String, dynamic> json) {
    final intervalCountValue =
        json['intervalCount'] ?? json['interval_count'] ?? 1;
    final intervalCount = intervalCountValue is num
        ? intervalCountValue.toInt()
        : int.tryParse(intervalCountValue.toString()) ?? 1;

    return SubscriptionPlan(
      offerRevision: json['offerRevision'] as int?,
      id: json['id'] ?? '',
      name: json['name'] ?? '',
      description: json['description'] ?? '',
      // Handle both cents (new) and dollars (legacy)
      priceCents: json['priceCents'] ?? 0,
      currency: json['currency'] ?? 'USD',
      interval: json['interval'] ?? '',
      intervalCount: intervalCount,
      stripeProductId: json['stripeProductId'],
      stripePriceId: json['stripePriceId'],
      appleProductId: json['appleProductId'],
      googleProductId: json['googleProductId'],
      iapProductDetails: null, // Initially null, will be set later
    );
  }

  // Create a copy of this plan with IAP product details
  SubscriptionPlan copyWithIAPDetails(ProductDetails? productDetails) {
    return SubscriptionPlan(
      id: id,
      offerRevision: offerRevision,
      name: name,
      description: description,
      priceCents: priceCents,
      currency: currency,
      interval: interval,
      intervalCount: intervalCount,
      stripeProductId: stripeProductId,
      stripePriceId: stripePriceId,
      appleProductId: appleProductId,
      googleProductId: googleProductId,
      iapProductDetails: productDetails,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      if (offerRevision != null) 'offerRevision': offerRevision,
      'name': name,
      'description': description,
      'priceCents': priceCents,
      'currency': currency,
      'interval': interval,
      'intervalCount': intervalCount,
      'stripeProductId': stripeProductId,
      'stripePriceId': stripePriceId,
      'appleProductId': appleProductId,
      'googleProductId': googleProductId,
      // We don't include iapProductDetails in JSON
    };
  }

  // Convenience getters
  double get price => amountFromSmallestUnit(priceCents, currency);

  String get formattedPrice {
    return formatPrice(priceCents, currency);
  }

  String get formattedPriceWithInterval {
    return '$formattedPrice / $interval';
  }

  // Get localized price if available from IAP
  String get displayPrice {
    if (iapProductDetails != null) {
      return '${iapProductDetails!.price} / $interval';
    }
    return formattedPriceWithInterval;
  }
}
