import 'package:flutter_app/models/payment_method_model.dart'
    show PaymentMethod;
import 'package:flutter_app/models/subscription_plan_model.dart';
import 'package:flutter_app/utils/currency.dart';

class Subscription {
  final String id;
  final String userId;
  final String planId;
  final String planName;
  final double price;
  final SubscriptionStatus status;

  /// Whether this subscription gives access right now. Decided by the server;
  /// never work it out from the status or the dates.
  final bool isEntitled;
  final bool? _manageable;
  bool get isManageable =>
      _manageable ??
      ((provider == 'STRIPE' || provider == 'APPLE' || provider == 'GOOGLE') &&
          (isPastDue || (isEntitled && (isActive || isTrialing))) &&
          !isScheduledToCancel);
  final String provider;
  final DateTime? currentPeriodStart;
  final DateTime? currentPeriodEnd;
  final DateTime? canceledAt;
  final DateTime createdAt;

  // Payment related fields
  final String? paymentId; // Stripe payment ID or IAP transaction ID
  final String? paymentMethodId; // ID of the payment method used (for Stripe)
  final PaymentMethod? paymentMethod; // Details of the payment method used
  final SubscriptionPlan? plan; // Details of the payment method used

  // IAP specific fields
  final String? stripeSubscriptionId; // Stripe subscription ID
  final String?
  appleOriginalTransactionId; // For Apple subscriptions (matches backend field)
  final String?
  googlePurchaseToken; // For Google subscriptions (matches backend field)

  Subscription({
    required this.id,
    required this.userId,
    required this.planId,
    required this.planName,
    required this.price,
    required this.status,
    this.isEntitled = false,
    bool? isManageable,
    required this.provider,
    required this.currentPeriodStart,
    required this.currentPeriodEnd,
    this.canceledAt,
    required this.createdAt,
    this.paymentId,
    this.paymentMethodId,
    this.paymentMethod,
    this.plan,
    this.appleOriginalTransactionId,
    this.googlePurchaseToken,
    this.stripeSubscriptionId,
  }) : _manageable = isManageable;

  // Convenience getter to check if subscription is active
  bool get isActive => status == SubscriptionStatus.active;
  bool get isTrialing => status == SubscriptionStatus.trialing;
  bool get isCanceled => status == SubscriptionStatus.canceled;
  bool get isExpirationInFuture =>
      currentPeriodEnd?.isAfter(DateTime.now()) == true;
  bool get isPastDue => status == SubscriptionStatus.pastDue;

  /// Has access and will not renew.
  bool get isScheduledToCancel =>
      isEntitled && (isCanceled || (isTrialing && canceledAt != null));

  /// Only Stripe subscriptions are managed here. The others belong to the App
  /// Store, Google Play or an administrator.
  bool get isStripe => provider == 'STRIPE';
  String get displayStatusText => isScheduledToCancel
      ? 'SCHEDULED TO CANCEL'
      : (Subscription.statusToString(status)?.replaceAll('_', ' ') ??
            'UNKNOWN');

  // Parse from JSON
  factory Subscription.fromJson(Map<String, dynamic> json) {
    // Handle plan data safely
    final planData = json['plan'];
    String planId = '';
    String planName = '';
    double resolvedPrice = 0.0;

    if (planData != null && planData is Map) {
      final planMap = Map<String, dynamic>.from(planData);
      planId = planMap['id'] ?? '';
      planName = planMap['name'] ?? '';
      final planPriceCents = planMap['priceCents'];
      if (planPriceCents is num) {
        resolvedPrice = amountFromSmallestUnit(
          planPriceCents.toInt(),
          planMap['currency']?.toString() ?? 'USD',
        );
      }
    }

    final rawPrice = json['price'];
    if (rawPrice is num) {
      resolvedPrice = rawPrice.toDouble();
    }

    return Subscription(
      id: json['id'] ?? '',
      userId: json['userId'] ?? json['user'] ?? '',
      planId: planId,
      planName: planName,
      price: resolvedPrice,
      status: Subscription.statusFromString(json['status'] ?? ''),
      isEntitled: json['isEntitled'] == true,
      isManageable: json['isManageable'] as bool?,
      provider: json['provider'] ?? '',
      currentPeriodStart: DateTime.tryParse(
        json['currentPeriodStart']?.toString() ?? '',
      ),
      currentPeriodEnd: DateTime.tryParse(
        json['currentPeriodEnd']?.toString() ?? '',
      ),
      canceledAt: json['canceledAt'] != null
          ? DateTime.parse(json['canceledAt'])
          : null,
      createdAt: DateTime.parse(json['createdAt']),
      // Payment related fields
      paymentId: json['paymentId'],
      paymentMethodId: json['paymentMethodId'],
      paymentMethod: json['paymentMethod'] != null
          ? PaymentMethod.fromJson(
              Map<String, dynamic>.from(json['paymentMethod']),
            )
          : null,
      plan: planData != null && planData is Map && planData.isNotEmpty
          ? SubscriptionPlan.fromJson(Map<String, dynamic>.from(planData))
          : null,
      // IAP specific fields
      stripeSubscriptionId: json['stripeSubscriptionId'],
      appleOriginalTransactionId: json['appleOriginalTransactionId'],
      googlePurchaseToken: json['googlePurchaseToken'],
    );
  }

  // Convert to JSON
  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'userId': userId,
      'user': userId,
      'plan': {'id': planId, 'name': planName},
      'price': price,
      'status': Subscription.statusToString(status),
      'isEntitled': isEntitled,
      'provider': provider,
      'currentPeriodStart': currentPeriodStart?.toIso8601String(),
      'currentPeriodEnd': currentPeriodEnd?.toIso8601String(),
      'canceledAt': canceledAt?.toIso8601String(),
      'createdAt': createdAt.toIso8601String(),
      'paymentId': paymentId,
      'paymentMethodId': paymentMethodId,
      'paymentMethod': paymentMethod?.toJson(),
      'stripeSubscriptionId': stripeSubscriptionId,
      'appleOriginalTransactionId': appleOriginalTransactionId,
      'googlePurchaseToken': googlePurchaseToken,
    };
  }

  static SubscriptionStatus statusFromString(String status) {
    if (status == 'ACTIVE') {
      return SubscriptionStatus.active;
    } else if (status == 'CANCELED') {
      return SubscriptionStatus.canceled;
    } else if (status == 'EXPIRED') {
      return SubscriptionStatus.expired;
    } else if (status == 'PAST_DUE') {
      return SubscriptionStatus.pastDue;
    } else if (status == 'TRIALING') {
      return SubscriptionStatus.trialing;
    } else if (status == 'PENDING') {
      return SubscriptionStatus.pending;
    } else {
      return SubscriptionStatus.none;
    }
  }

  static String? statusToString(SubscriptionStatus status) {
    if (status == SubscriptionStatus.active) {
      return 'ACTIVE';
    } else if (status == SubscriptionStatus.canceled) {
      return 'CANCELED';
    } else if (status == SubscriptionStatus.expired) {
      return 'EXPIRED';
    } else if (status == SubscriptionStatus.pastDue) {
      return 'PAST_DUE';
    } else if (status == SubscriptionStatus.trialing) {
      return 'TRIALING';
    } else if (status == SubscriptionStatus.pending) {
      return 'PENDING';
    } else {
      return null;
    }
  }
}

enum SubscriptionStatus {
  active,
  canceled,
  expired,
  pastDue,
  trialing,
  pending,
  none,
}
