import 'package:equatable/equatable.dart';
import 'package:flutter_app/models/payment_method_model.dart';

abstract class SubscriptionEvent extends Equatable {
  const SubscriptionEvent();

  @override
  List<Object?> get props => [];
}

class InitializePaymentServicesEvent extends SubscriptionEvent {
  const InitializePaymentServicesEvent();
}

class LoadUserSubscriptionDataEvent extends SubscriptionEvent {
  final String userId;
  final bool shouldSync;

  /// Keep showing the current data meanwhile, and also if loading fails.
  final bool silent;

  const LoadUserSubscriptionDataEvent({
    required this.userId,
    this.shouldSync = true,
    this.silent = false,
  });

  @override
  List<Object> get props => [userId, shouldSync, silent];
}

class SyncSubscriptionsEvent extends SubscriptionEvent {
  final bool silent;

  const SyncSubscriptionsEvent({this.silent = false});

  @override
  List<Object> get props => [silent];
}

class ResetSubscriptionStateEvent extends SubscriptionEvent {
  const ResetSubscriptionStateEvent();
}

class RestorePurchasesEvent extends SubscriptionEvent {
  final String userId;

  const RestorePurchasesEvent({required this.userId});

  @override
  List<Object> get props => [userId];
}

class SubscribeEvent extends SubscriptionEvent {
  final String userId;
  final String planId;
  final String paymentMethodId;
  final PaymentMethodType paymentMethodType;

  const SubscribeEvent({
    required this.userId,
    required this.planId,
    required this.paymentMethodId,
    required this.paymentMethodType,
  });

  @override
  List<Object> get props => [
    userId,
    planId,
    paymentMethodId,
    paymentMethodType,
  ];
}

class CancelSubscriptionEvent extends SubscriptionEvent {
  final String subscriptionId;

  const CancelSubscriptionEvent({required this.subscriptionId});

  @override
  List<Object> get props => [subscriptionId];
}

class HandleAppleSubscriptionCancellationEvent extends SubscriptionEvent {
  final String subscriptionId;

  const HandleAppleSubscriptionCancellationEvent({
    required this.subscriptionId,
  });

  @override
  List<Object> get props => [subscriptionId];
}

class HandleGoogleSubscriptionCancellationEvent extends SubscriptionEvent {
  final String subscriptionId;

  const HandleGoogleSubscriptionCancellationEvent({
    required this.subscriptionId,
  });

  @override
  List<Object> get props => [subscriptionId];
}

class AddPaymentMethodEvent extends SubscriptionEvent {
  final String userId;
  final String paymentMethodId;
  final bool isDefault;

  const AddPaymentMethodEvent({
    required this.userId,
    required this.paymentMethodId,
    this.isDefault = false,
  });

  @override
  List<Object> get props => [userId, paymentMethodId, isDefault];
}

class AddPaymentMethodWithUIEvent extends SubscriptionEvent {
  final String userId;
  final bool isDefault;
  final bool reuseConfirmedCard;

  const AddPaymentMethodWithUIEvent({
    required this.userId,
    this.isDefault = false,
    this.reuseConfirmedCard = true,
  });

  @override
  List<Object> get props => [userId, isDefault, reuseConfirmedCard];
}

class RemovePaymentMethodEvent extends SubscriptionEvent {
  final String paymentMethodId;

  const RemovePaymentMethodEvent({required this.paymentMethodId});

  @override
  List<Object> get props => [paymentMethodId];
}

class SetDefaultPaymentMethodEvent extends SubscriptionEvent {
  final String paymentMethodId;

  const SetDefaultPaymentMethodEvent({required this.paymentMethodId});

  @override
  List<Object> get props => [paymentMethodId];
}

class GetSubscriptionDetailsEvent extends SubscriptionEvent {
  final String subscriptionId;

  const GetSubscriptionDetailsEvent({required this.subscriptionId});

  @override
  List<Object> get props => [subscriptionId];
}
