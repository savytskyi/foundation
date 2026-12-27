import 'package:flutter_app/repositories/subscription_repository.dart'
    show SubscriptionResource;
import 'package:equatable/equatable.dart';
import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/models/subscription_model.dart';
import 'package:flutter_app/models/subscription_plan_model.dart';
import 'package:in_app_purchase/in_app_purchase.dart';

abstract class SubscriptionState extends Equatable {
  const SubscriptionState();

  @override
  List<Object?> get props => [];
}

class SubscriptionInitial extends SubscriptionState {
  const SubscriptionInitial();
}

class SubscriptionLoading extends SubscriptionState {
  const SubscriptionLoading();
}

class SubscriptionLoaded extends SubscriptionState {
  final List<Subscription> subscriptions;
  final List<PaymentMethod> paymentMethods;
  final List<SubscriptionPlan> plans;
  final List<ProductDetails> iapProducts;
  final bool isInitialized;
  final bool isIAPAvailable;
  final bool isStripeAvailable;
  final List<Subscription> lastSyncResult;
  final Set<SubscriptionResource> pending;
  final Map<SubscriptionResource, String> errors;

  const SubscriptionLoaded({
    this.subscriptions = const [],
    this.paymentMethods = const [],
    this.plans = const [],
    this.iapProducts = const [],
    this.isInitialized = false,
    this.isIAPAvailable = false,
    this.isStripeAvailable = false,
    this.lastSyncResult = const [],
    this.pending = const {},
    this.errors = const {},
  });

  SubscriptionLoaded copyWith({
    List<Subscription>? subscriptions,
    List<PaymentMethod>? paymentMethods,
    List<SubscriptionPlan>? plans,
    List<ProductDetails>? iapProducts,
    bool? isInitialized,
    bool? isIAPAvailable,
    bool? isStripeAvailable,
    List<Subscription>? lastSyncResult,
    Map<SubscriptionResource, String>? errors,
  }) {
    return SubscriptionLoaded(
      subscriptions: subscriptions ?? this.subscriptions,
      paymentMethods: paymentMethods ?? this.paymentMethods,
      plans: plans ?? this.plans,
      iapProducts: iapProducts ?? this.iapProducts,
      isInitialized: isInitialized ?? this.isInitialized,
      isIAPAvailable: isIAPAvailable ?? this.isIAPAvailable,
      isStripeAvailable: isStripeAvailable ?? this.isStripeAvailable,
      lastSyncResult: lastSyncResult ?? this.lastSyncResult,
      pending: pending,
      errors: errors ?? this.errors,
    );
  }

  bool get hasActiveSubscription =>
      subscriptions.any((subscription) => subscription.isEntitled);

  bool isReady(SubscriptionResource resource) =>
      !pending.contains(resource) && !errors.containsKey(resource);

  bool get hadSyncChanges => lastSyncResult.isNotEmpty;

  @override
  List<Object> get props => [
    subscriptions,
    paymentMethods,
    plans,
    iapProducts,
    isInitialized,
    isIAPAvailable,
    isStripeAvailable,
    lastSyncResult,
    pending,
    errors,
  ];
}

class SubscriptionError extends SubscriptionState {
  final String message;
  final bool retryCardAttachment;

  const SubscriptionError({
    required this.message,
    this.retryCardAttachment = false,
  });

  @override
  List<Object> get props => [message, retryCardAttachment];
}

class SubscriptionSubscribing extends SubscriptionState {
  final SubscriptionLoaded? previousState;

  const SubscriptionSubscribing({this.previousState});

  @override
  List<Object?> get props => previousState == null ? [] : [previousState];
}

class SubscriptionCancelling extends SubscriptionState {
  final SubscriptionLoaded? previousState;

  const SubscriptionCancelling({this.previousState});

  @override
  List<Object?> get props => previousState == null ? [] : [previousState];
}

class SubscriptionSyncing extends SubscriptionState {
  final SubscriptionLoaded previousState;

  const SubscriptionSyncing({required this.previousState});

  @override
  List<Object> get props => [previousState];
}

class SubscriptionPaymentLoading extends SubscriptionState {
  final SubscriptionLoaded previousState;

  const SubscriptionPaymentLoading({required this.previousState});

  @override
  List<Object> get props => [previousState];
}
