import 'package:flutter_app/repositories/subscription_repository.dart'
    show SubscriptionResource;
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/models/subscription_model.dart';
import 'package:flutter_app/models/subscription_plan_model.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:in_app_purchase/in_app_purchase.dart';
import 'package:intl/intl.dart';

class SubscriptionLoadedWidget extends StatelessWidget {
  final SubscriptionLoaded state;
  final VoidCallback? onRefresh;
  final VoidCallback? onRetry;
  final VoidCallback? onRestorePurchases;
  final void Function(String planId, bool useIap, String? paymentMethodId)?
  onSubscribe;

  /// Cancels a Stripe subscription or opens the store that bills it.
  final void Function(Subscription subscription)? onManage;

  const SubscriptionLoadedWidget({
    super.key,
    required this.state,
    this.onRefresh,
    this.onRetry,
    this.onRestorePurchases,
    this.onSubscribe,
    this.onManage,
  });

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: () async {
        onRefresh?.call();
      },
      child: SingleChildScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (!state.isReady(SubscriptionResource.subscriptions))
              _resourceStatus(
                SubscriptionResource.subscriptions,
                'subscriptions',
              )
            else
              _SubscriptionStatusSection(
                subscriptions: state.subscriptions,
                hasActiveSubscription: state.hasActiveSubscription,
                onManage: onManage,
              ),
            const SizedBox(height: 24),
            if (!state.isReady(SubscriptionResource.plans))
              _resourceStatus(SubscriptionResource.plans, 'plans')
            else
              _AvailablePlansSection(
                plans: state.plans,
                subscriptions: state.subscriptions,
                iapProducts: state.iapProducts,
                paymentMethods: state.paymentMethods,
                isIAPAvailable: state.isIAPAvailable,
                isStripeAvailable:
                    state.isStripeAvailable &&
                    state.isReady(SubscriptionResource.paymentMethods),
                onSubscribe: state.isReady(SubscriptionResource.subscriptions)
                    ? onSubscribe
                    : null,
                onRestorePurchases: onRestorePurchases,
              ),
            const SizedBox(height: 24),
            if (!state.isReady(SubscriptionResource.paymentMethods))
              _resourceStatus(
                SubscriptionResource.paymentMethods,
                'payment methods',
              )
            else if (state.paymentMethods.isNotEmpty)
              _PaymentMethodsSection(paymentMethods: state.paymentMethods),
            if (state.hadSyncChanges) ...[
              const SizedBox(height: 24),
              _SyncResultSection(syncResult: state.lastSyncResult),
            ],
          ],
        ),
      ),
    );
  }

  Widget _resourceStatus(SubscriptionResource resource, String name) {
    final error = state.errors[resource];
    if (error == null) return Text('Loading $name…');
    return Row(
      children: [
        Expanded(child: Text(error)),
        TextButton(onPressed: onRetry, child: Text('Retry $name')),
      ],
    );
  }
}

class _SubscriptionStatusSection extends StatelessWidget {
  final List<Subscription> subscriptions;
  final bool hasActiveSubscription;
  final void Function(Subscription subscription)? onManage;

  const _SubscriptionStatusSection({
    required this.subscriptions,
    required this.hasActiveSubscription,
    this.onManage,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  hasActiveSubscription ? Icons.check_circle : Icons.cancel,
                  color: hasActiveSubscription ? Colors.green : Colors.red,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    hasActiveSubscription
                        ? 'Active Subscription'
                        : 'No Active Subscription',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            if (subscriptions.isEmpty)
              const Text('No subscriptions found')
            else
              ...subscriptions.map(
                (subscription) => _SubscriptionTile(
                  subscription: subscription,
                  onManage: onManage,
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _SubscriptionTile extends StatelessWidget {
  final Subscription subscription;
  final void Function(Subscription subscription)? onManage;

  const _SubscriptionTile({required this.subscription, this.onManage});

  @override
  Widget build(BuildContext context) {
    final MaterialColor color;
    if (subscription.isPastDue) {
      color = Colors.red;
    } else if (subscription.isScheduledToCancel) {
      color = Colors.orange;
    } else {
      color = subscription.isEntitled ? Colors.green : Colors.grey;
    }
    final end = subscription.currentPeriodEnd;
    final endDate = end == null
        ? null
        : DateFormat.yMMMd().format(end.toLocal());
    final willRenew =
        subscription.provider != 'ADMIN' &&
        (subscription.isActive || subscription.isTrialing) &&
        !subscription.isScheduledToCancel;
    final manageLabel = switch (subscription.provider) {
      'APPLE' => 'Manage in the App Store',
      'GOOGLE' => 'Manage in Google Play',
      'STRIPE' when !subscription.isCanceled => 'Cancel subscription',
      _ => null,
    };

    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: color.shade50,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: color.shade200),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Text(
                  subscription.planName.isEmpty
                      ? subscription.provider
                      : subscription.planName,
                  style: const TextStyle(
                    color: Colors.black87,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              Text(
                subscription.displayStatusText,
                style: TextStyle(
                  color: color.shade700,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            endDate == null
                ? 'Billing period date unavailable'
                : subscription.isEntitled
                ? '${willRenew ? 'Renews' : 'Ends'} on $endDate'
                : subscription.isPastDue
                ? 'Access has expired'
                : 'Ended',
            style: TextStyle(color: Colors.grey.shade700, fontSize: 12),
          ),
          if (subscription.isPastDue)
            Text(
              subscription.isEntitled
                  ? 'Payment failed. Update your payment method to keep access.'
                  : 'Payment failed. Pay the outstanding invoice to restore access.',
              style: TextStyle(color: color.shade700, fontSize: 12),
            ),
          if (onManage != null &&
              (subscription.isManageable ||
                  (subscription.isEntitled && !subscription.isStripe)) &&
              manageLabel != null)
            TextButton(
              onPressed: () => onManage!(subscription),
              child: Text(manageLabel),
            ),
        ],
      ),
    );
  }
}

class _AvailablePlansSection extends StatelessWidget {
  final List<SubscriptionPlan> plans;
  final List<Subscription> subscriptions;
  final List<ProductDetails> iapProducts;
  final List<PaymentMethod> paymentMethods;
  final bool isIAPAvailable;
  final bool isStripeAvailable;
  final void Function(String planId, bool useIap, String? paymentMethodId)?
  onSubscribe;
  final VoidCallback? onRestorePurchases;

  const _AvailablePlansSection({
    required this.plans,
    required this.subscriptions,
    required this.iapProducts,
    required this.paymentMethods,
    required this.isIAPAvailable,
    required this.isStripeAvailable,
    this.onSubscribe,
    this.onRestorePurchases,
  });

  @override
  Widget build(BuildContext context) {
    final stripePaymentMethods = paymentMethods
        .where((method) => method.type == PaymentMethodType.stripe)
        .toList();
    PaymentMethod? defaultStripePaymentMethod;
    if (stripePaymentMethods.isNotEmpty) {
      defaultStripePaymentMethod = stripePaymentMethods.firstWhere(
        (method) => method.isDefault,
        orElse: () => stripePaymentMethods.first,
      );
    }
    final selectedStripePaymentMethodId =
        defaultStripePaymentMethod?.stripePaymentMethodId ??
        defaultStripePaymentMethod?.id;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Available Plans',
              style: Theme.of(
                context,
              ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                if (isIAPAvailable)
                  Chip(
                    label: const Text('In-App Purchase'),
                    backgroundColor: Colors.blue.shade100,
                  ),
                if (isIAPAvailable && isStripeAvailable)
                  const SizedBox(width: 8),
                if (isStripeAvailable)
                  Chip(
                    label: const Text('Stripe'),
                    backgroundColor: Colors.purple.shade100,
                  ),
              ],
            ),
            const SizedBox(height: 12),
            if (onRestorePurchases != null)
              Align(
                alignment: Alignment.centerLeft,
                child: TextButton.icon(
                  onPressed: onRestorePurchases,
                  icon: const Icon(Icons.restore),
                  label: const Text('Restore Purchases'),
                ),
              ),
            if (onRestorePurchases != null) const SizedBox(height: 8),
            if (plans.isEmpty)
              const Text('No plans available')
            else
              ...plans.map((plan) {
                final current = subscriptions
                    .where(
                      (subscription) =>
                          subscription.isEntitled || subscription.isManageable,
                    )
                    .toList();
                bool hasThisPlan(bool isCanceled) => current.any(
                  (subscription) =>
                      subscription.planId == plan.id &&
                      subscription.isCanceled == isCanceled,
                );
                bool isBilledBy(String provider) => current.any(
                  (subscription) => subscription.provider == provider,
                );

                // Never offer a second subscription next to a running one: a
                // Stripe subscription is changed through Stripe, and a store
                // subscription through that store. Apple switches plans inside
                // its subscription group; Google would add a second one.
                final hasIapProduct = (plan.iapProductId ?? '')
                    .trim()
                    .isNotEmpty;
                final canUseIap =
                    isIAPAvailable &&
                    hasIapProduct &&
                    !isBilledBy('STRIPE') &&
                    !isBilledBy('GOOGLE') &&
                    !(isBilledBy('APPLE') && PlatformHelper.isAndroid);
                final canUseStripe =
                    isStripeAvailable &&
                    selectedStripePaymentMethodId != null &&
                    !isBilledBy('APPLE') &&
                    !isBilledBy('GOOGLE');
                final needsPayment = current.any(
                  (subscription) =>
                      subscription.isStripe &&
                      subscription.isPastDue &&
                      subscription.planId == plan.id,
                );
                final canSubscribe =
                    (!hasThisPlan(false) || needsPayment) &&
                    (canUseIap || canUseStripe);

                return _PlanTile(
                  plan: plan,
                  onSubscribe: onSubscribe,
                  useIap: canUseIap,
                  paymentMethodId: selectedStripePaymentMethodId,
                  isResuming:
                      canUseStripe && hasThisPlan(true) && isBilledBy('STRIPE'),
                  needsPayment: needsPayment,
                  enabled: canSubscribe,
                );
              }),
          ],
        ),
      ),
    );
  }
}

class _PlanTile extends StatelessWidget {
  final SubscriptionPlan plan;
  final void Function(String planId, bool useIap, String? paymentMethodId)?
  onSubscribe;
  final bool useIap;
  final String? paymentMethodId;
  final bool isResuming;
  final bool needsPayment;
  final bool enabled;

  const _PlanTile({
    required this.plan,
    this.onSubscribe,
    this.useIap = false,
    this.paymentMethodId,
    this.isResuming = false,
    this.needsPayment = false,
    this.enabled = true,
  });

  @override
  Widget build(BuildContext context) {
    final details = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          plan.name,
          style: const TextStyle(
            color: Colors.black87,
            fontWeight: FontWeight.w600,
          ),
        ),
        if (plan.description.isNotEmpty) ...[
          const SizedBox(height: 4),
          Text(
            plan.description,
            style: const TextStyle(color: Colors.black54, fontSize: 12),
          ),
        ],
      ],
    );
    final purchase = [
      Text(
        plan.displayPrice,
        style: const TextStyle(
          color: Colors.black87,
          fontWeight: FontWeight.bold,
          fontSize: 16,
        ),
      ),
      const SizedBox(width: 8),
      ElevatedButton(
        onPressed: onSubscribe == null || !enabled
            ? null
            : () {
                onSubscribe!(plan.id, useIap, paymentMethodId);
              },
        child: Text(
          needsPayment
              ? 'Pay now'
              : isResuming
              ? 'Resume'
              : 'Subscribe',
        ),
      ),
    ];
    // Side by side there is no room for large text.
    final isLargeText = MediaQuery.textScalerOf(context).scale(1) > 1.3;

    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.grey.shade50,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: Colors.grey.shade300),
      ),
      child: isLargeText
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [details, const SizedBox(height: 8), ...purchase],
            )
          : Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(child: details),
                ...purchase,
              ],
            ),
    );
  }
}

class _PaymentMethodsSection extends StatelessWidget {
  final List<PaymentMethod> paymentMethods;

  const _PaymentMethodsSection({required this.paymentMethods});

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Payment Methods',
              style: Theme.of(
                context,
              ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 12),
            ...paymentMethods.map(
              (method) => _PaymentMethodTile(method: method),
            ),
          ],
        ),
      ),
    );
  }
}

class _PaymentMethodTile extends StatelessWidget {
  final PaymentMethod method;

  const _PaymentMethodTile({required this.method});

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: method.isDefault ? Colors.blue.shade50 : Colors.grey.shade50,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(
          color: method.isDefault ? Colors.blue.shade200 : Colors.grey.shade300,
        ),
      ),
      child: Row(
        children: [
          Icon(
            Icons.credit_card,
            color: method.isDefault
                ? Colors.blue.shade600
                : Colors.grey.shade600,
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${method.brand} •••• ${method.last4}',
                  style: const TextStyle(
                    color: Colors.black87,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                if (method.expiryMonth != null)
                  Text(
                    'Expires ${method.expiryDate}',
                    style: const TextStyle(color: Colors.black54, fontSize: 12),
                  ),
              ],
            ),
          ),
          if (method.isDefault)
            Chip(
              label: const Text('Default'),
              backgroundColor: Colors.blue.shade100,
            ),
        ],
      ),
    );
  }
}

class _SyncResultSection extends StatelessWidget {
  final List<Subscription> syncResult;

  const _SyncResultSection({required this.syncResult});

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(Icons.sync, color: Colors.green.shade600),
                const SizedBox(width: 8),
                Text(
                  'Recent Sync',
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              'Found ${syncResult.length} subscription updates',
              style: const TextStyle(color: Colors.grey),
            ),
          ],
        ),
      ),
    );
  }
}
