enum PaymentMethodType { stripe, iap }

class PaymentMethod {
  final String id;
  final String userId;
  final String? brand;
  final String? last4;
  final String? expiryMonth;
  final String? expiryYear;
  final bool isDefault;
  final PaymentMethodType type;
  final String? stripePaymentMethodId;

  PaymentMethod({
    required this.id,
    required this.userId,
    required this.brand,
    required this.last4,
    required this.expiryMonth,
    required this.expiryYear,
    this.isDefault = false,
    this.type = PaymentMethodType.stripe,
    this.stripePaymentMethodId,
  });

  factory PaymentMethod.fromJson(Map<String, dynamic> json) {
    return PaymentMethod(
      id: json['id'],
      userId: json['userId'],
      brand: json['brand'],
      last4: json['last4'],
      expiryMonth: _parseNullableString(json['expMonth']),
      expiryYear: _parseNullableString(json['expYear']),
      isDefault: json['isDefault'] ?? false,
      type: _parseType(json['type'] ?? 'card'),
      stripePaymentMethodId: json['stripePaymentMethodId'],
    );
  }

  PaymentMethod copyWith({bool? isDefault}) => PaymentMethod(
    id: id,
    userId: userId,
    brand: brand,
    last4: last4,
    expiryMonth: expiryMonth,
    expiryYear: expiryYear,
    isDefault: isDefault ?? this.isDefault,
    type: type,
    stripePaymentMethodId: stripePaymentMethodId,
  );

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'userId': userId,
      'brand': brand,
      'last4': last4,
      'expMonth': expiryMonth,
      'expYear': expiryYear,
      'isDefault': isDefault,
      'type': type == PaymentMethodType.stripe ? 'CARD' : 'IAP',
      'stripePaymentMethodId': stripePaymentMethodId,
    };
  }

  static PaymentMethodType _parseType(String type) {
    switch (type.toLowerCase()) {
      case 'iap':
      case 'apple':
      case 'google':
        return PaymentMethodType.iap;
      case 'card':
      case 'stripe':
      default:
        return PaymentMethodType.stripe;
    }
  }

  static String? _parseNullableString(dynamic value) {
    if (value == null) return null;
    return value.toString();
  }

  // Convenience methods
  String get displayName => '$brand •••• $last4';
  String get expiryDate => '$expiryMonth/$expiryYear';
}
