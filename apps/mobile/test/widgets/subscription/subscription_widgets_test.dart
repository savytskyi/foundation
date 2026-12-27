import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_event.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/models/subscription_model.dart';
import 'package:flutter_app/models/subscription_plan_model.dart';
import 'package:flutter_app/widgets/subscription/state_widgets/subscription_loaded_widget.dart';

class MockSubscriptionBloc
    extends MockBloc<SubscriptionEvent, SubscriptionState>
    implements SubscriptionBloc {}

PaymentMethod _buildMethod({
  required String id,
  required String brand,
  required String last4,
  bool isDefault = false,
  String? expiryMonth,
  String? expiryYear,
  PaymentMethodType type = PaymentMethodType.stripe,
  String? stripePaymentMethodId,
}) {
  return PaymentMethod(
    id: id,
    userId: 'user-1',
    brand: brand,
    last4: last4,
    expiryMonth: expiryMonth,
    expiryYear: expiryYear,
    isDefault: isDefault,
    type: type,
    stripePaymentMethodId: stripePaymentMethodId,
  );
}

Subscription _buildSubscription({
  required String id,
  required String planId,
  required String planName,
  required SubscriptionStatus status,
  String provider = 'STRIPE',
  bool isEntitled = true,
  DateTime? currentPeriodEnd,
  DateTime? canceledAt,
}) {
  final now = DateTime.now().toUtc();
  return Subscription(
    id: id,
    userId: 'user-1',
    planId: planId,
    planName: planName,
    price: 9.99,
    status: status,
    isEntitled: isEntitled,
    provider: provider,
    currentPeriodStart: now.subtract(const Duration(days: 10)),
    currentPeriodEnd: currentPeriodEnd ?? now.add(const Duration(days: 30)),
    canceledAt: canceledAt,
    createdAt: now.subtract(const Duration(days: 20)),
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets(
    'SubscriptionLoadedWidget subscribes with the default Stripe payment method id',
    (tester) async {
      String? receivedPlanId;
      bool? receivedUseIap;
      String? receivedPaymentMethodId;

      final state = SubscriptionLoaded(
        plans: [
          SubscriptionPlan(
            id: 'plan-1',
            name: 'Monthly',
            description: 'Monthly plan',
            priceCents: 999,
            currency: 'USD',
            interval: 'month',
          ),
        ],
        paymentMethods: [
          PaymentMethod(
            id: 'pm-local-1',
            userId: 'user-1',
            brand: 'visa',
            last4: '4242',
            expiryMonth: '12',
            expiryYear: '2030',
            isDefault: true,
            stripePaymentMethodId: 'pm_stripe_1',
          ),
        ],
        isInitialized: true,
        isStripeAvailable: true,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SubscriptionLoadedWidget(
              state: state,
              onSubscribe: (planId, useIap, paymentMethodId) {
                receivedPlanId = planId;
                receivedUseIap = useIap;
                receivedPaymentMethodId = paymentMethodId;
              },
            ),
          ),
        ),
      );

      await tester.tap(find.text('Subscribe').first);
      await tester.pump();

      expect(receivedPlanId, 'plan-1');
      expect(receivedUseIap, isFalse);
      expect(receivedPaymentMethodId, 'pm_stripe_1');
    },
  );

  testWidgets(
    'SubscriptionLoadedWidget disables Stripe subscribe when no Stripe payment method exists',
    (tester) async {
      final state = SubscriptionLoaded(
        plans: [
          SubscriptionPlan(
            id: 'plan-1',
            name: 'Monthly',
            description: 'Monthly plan',
            priceCents: 999,
            currency: 'USD',
            interval: 'month',
          ),
        ],
        paymentMethods: const [],
        isInitialized: true,
        isStripeAvailable: true,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SubscriptionLoadedWidget(
              state: state,
              onSubscribe: (_, __, ___) {},
            ),
          ),
        ),
      );

      final button = tester.widget<ElevatedButton>(
        find.widgetWithText(ElevatedButton, 'Subscribe').first,
      );
      expect(button.onPressed, isNull);
    },
  );

  testWidgets(
    'SubscriptionLoadedWidget shows resume state for scheduled cancellations',
    (tester) async {
      final now = DateTime.now().toUtc();
      final state = SubscriptionLoaded(
        plans: [
          SubscriptionPlan(
            id: 'plan-1',
            name: 'Monthly',
            description: 'Monthly plan',
            priceCents: 999,
            currency: 'USD',
            interval: 'month',
          ),
        ],
        subscriptions: [
          Subscription(
            id: 'sub-1',
            userId: 'user-1',
            planId: 'plan-1',
            planName: 'Monthly',
            price: 9.99,
            status: SubscriptionStatus.canceled,
            isEntitled: true,
            provider: 'STRIPE',
            currentPeriodStart: now.subtract(const Duration(days: 1)),
            currentPeriodEnd: now.add(const Duration(days: 29)),
            canceledAt: now,
            createdAt: now.subtract(const Duration(days: 10)),
          ),
        ],
        paymentMethods: [
          PaymentMethod(
            id: 'pm-local-1',
            userId: 'user-1',
            brand: 'visa',
            last4: '4242',
            expiryMonth: '12',
            expiryYear: '2030',
            isDefault: true,
            stripePaymentMethodId: 'pm_stripe_1',
          ),
        ],
        isInitialized: true,
        isStripeAvailable: true,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SubscriptionLoadedWidget(
              state: state,
              onSubscribe: (_, __, ___) {},
            ),
          ),
        ),
      );

      expect(find.text('Resume'), findsOneWidget);
      expect(find.text('SCHEDULED TO CANCEL'), findsOneWidget);
    },
  );

  testWidgets(
    'SubscriptionLoadedWidget refreshes, restores, syncs, and subscribes with IAP',
    (tester) async {
      final originalTargetPlatformOverride = debugDefaultTargetPlatformOverride;
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      try {
        var refreshed = false;
        var restored = false;
        String? receivedPlanId;
        bool? receivedUseIap;

        final now = DateTime.now().toUtc();
        final state = SubscriptionLoaded(
          plans: [
            SubscriptionPlan(
              id: 'plan-active',
              name: 'Current Plan',
              description: 'Already subscribed',
              priceCents: 999,
              currency: 'USD',
              interval: 'month',
              appleProductId: 'current.monthly',
            ),
            SubscriptionPlan(
              id: 'plan-iap',
              name: 'Premium IAP',
              description: 'Apple managed subscription',
              priceCents: 1999,
              currency: 'USD',
              interval: 'month',
              appleProductId: 'premium.monthly',
            ),
          ],
          subscriptions: [
            _buildSubscription(
              id: 'sub-active',
              planId: 'plan-active',
              planName: 'Current Plan',
              status: SubscriptionStatus.active,
              provider: 'APPLE',
            ),
            _buildSubscription(
              id: 'sub-past-due',
              planId: 'plan-past-due',
              planName: 'Past Due Plan',
              status: SubscriptionStatus.pastDue,
              provider: 'APPLE',
            ),
            _buildSubscription(
              id: 'sub-expired',
              planId: 'plan-expired',
              planName: 'Expired Plan',
              status: SubscriptionStatus.expired,
              isEntitled: false,
              currentPeriodEnd: now.subtract(const Duration(days: 1)),
            ),
          ],
          lastSyncResult: [
            _buildSubscription(
              id: 'sub-synced',
              planId: 'plan-iap',
              planName: 'Premium IAP',
              status: SubscriptionStatus.active,
              provider: 'APPLE',
            ),
          ],
          isInitialized: true,
          isIAPAvailable: true,
        );

        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: SubscriptionLoadedWidget(
                state: state,
                onRefresh: () {
                  refreshed = true;
                },
                onRestorePurchases: () {
                  restored = true;
                },
                onSubscribe: (planId, useIap, _) {
                  receivedPlanId = planId;
                  receivedUseIap = useIap;
                },
              ),
            ),
          ),
        );

        final refreshFuture = tester
            .state<RefreshIndicatorState>(find.byType(RefreshIndicator))
            .show();
        await tester.pump();
        await tester.pump(const Duration(seconds: 1));
        await refreshFuture;
        await tester.pump(const Duration(milliseconds: 300));

        await tester.tap(find.text('Restore Purchases'));
        await tester.pump();

        expect(refreshed, isTrue);
        expect(restored, isTrue);
        expect(find.text('Active Subscription'), findsOneWidget);
        expect(find.text('ACTIVE'), findsOneWidget);
        expect(find.text('PAST DUE'), findsOneWidget);
        expect(find.text('EXPIRED'), findsOneWidget);
        expect(find.text('In-App Purchase'), findsOneWidget);
        expect(find.text('Recent Sync'), findsOneWidget);
        expect(find.text('Found 1 subscription updates'), findsOneWidget);

        final subscribeButtons = find.widgetWithText(
          ElevatedButton,
          'Subscribe',
        );
        expect(subscribeButtons, findsNWidgets(2));
        expect(
          tester.widget<ElevatedButton>(subscribeButtons.first).onPressed,
          isNull,
        );

        await tester.ensureVisible(subscribeButtons.last);
        await tester.pump();
        await tester.tap(subscribeButtons.last);
        await tester.pump();

        expect(receivedPlanId, 'plan-iap');
        expect(receivedUseIap, isTrue);
      } finally {
        debugDefaultTargetPlatformOverride = originalTargetPlatformOverride;
      }
    },
  );

  testWidgets(
    'SubscriptionLoadedWidget falls back to local Stripe id when processor id is missing',
    (tester) async {
      final originalTargetPlatformOverride = debugDefaultTargetPlatformOverride;
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      try {
        String? receivedPlanId;
        bool? receivedUseIap;
        String? receivedPaymentMethodId;

        final state = SubscriptionLoaded(
          plans: [
            SubscriptionPlan(
              id: 'plan-stripe',
              name: 'Stripe Monthly',
              description: 'Card subscription',
              priceCents: 1299,
              currency: 'USD',
              interval: 'month',
            ),
          ],
          paymentMethods: [
            _buildMethod(
              id: 'pm-local-fallback',
              brand: 'Visa',
              last4: '1881',
              expiryMonth: '10',
              expiryYear: '2031',
            ),
          ],
          isInitialized: true,
          isIAPAvailable: true,
          isStripeAvailable: true,
        );

        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: SubscriptionLoadedWidget(
                state: state,
                onSubscribe: (planId, useIap, paymentMethodId) {
                  receivedPlanId = planId;
                  receivedUseIap = useIap;
                  receivedPaymentMethodId = paymentMethodId;
                },
              ),
            ),
          ),
        );

        expect(find.text('In-App Purchase'), findsOneWidget);
        expect(find.text('Stripe'), findsOneWidget);
        expect(find.text('Visa •••• 1881'), findsOneWidget);
        expect(find.text('Default'), findsNothing);

        await tester.tap(find.text('Subscribe'));
        await tester.pump();

        expect(receivedPlanId, 'plan-stripe');
        expect(receivedUseIap, isFalse);
        expect(receivedPaymentMethodId, 'pm-local-fallback');
      } finally {
        debugDefaultTargetPlatformOverride = originalTargetPlatformOverride;
      }
    },
  );

  group('SubscriptionLoadedWidget', () {
    final monthly = SubscriptionPlan(
      id: 'monthly',
      name: 'Monthly',
      description: '',
      priceCents: 999,
      currency: 'USD',
      interval: 'month',
      appleProductId: 'sub.monthly',
      googleProductId: 'sub.monthly',
    );
    final annual = SubscriptionPlan(
      id: 'annual',
      name: 'Annual',
      description: '',
      priceCents: 9999,
      currency: 'USD',
      interval: 'year',
      appleProductId: 'sub.annual',
      googleProductId: 'sub.annual',
    );

    Future<void> pump(
      WidgetTester tester, {
      required Subscription subscription,
      void Function(Subscription)? onManage,
    }) => tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SubscriptionLoadedWidget(
            state: SubscriptionLoaded(
              plans: [monthly, annual],
              subscriptions: [subscription],
              paymentMethods: [
                _buildMethod(
                  id: 'pm',
                  brand: 'Visa',
                  last4: '4242',
                  stripePaymentMethodId: 'pm_1',
                ),
              ],
              isInitialized: true,
              isIAPAvailable: true,
              isStripeAvailable: true,
            ),
            onSubscribe: (_, __, ___) {},
            onManage: onManage ?? (_) {},
          ),
        ),
      ),
    );

    List<bool> enabledPlans(WidgetTester tester) => tester
        .widgetList<ElevatedButton>(find.byType(ElevatedButton))
        .map((button) => button.onPressed != null)
        .toList();

    testWidgets('believes the server, not the status or dates', (tester) async {
      await pump(
        tester,
        subscription: _buildSubscription(
          id: 's',
          planId: 'monthly',
          planName: 'Monthly',
          status: SubscriptionStatus.active,
          isEntitled: false,
        ),
      );

      expect(find.text('No Active Subscription'), findsOneWidget);
      expect(find.text('Ended'), findsOneWidget);
      expect(enabledPlans(tester), [true, true]);
    });

    testWidgets('never sells a second subscription through another provider', (
      tester,
    ) async {
      // Android, where Google would add a subscription to an Apple one.
      for (final (provider, expected) in [
        ('APPLE', [false, false]),
        ('GOOGLE', [false, false]),
        ('STRIPE', [false, true]),
      ]) {
        await pump(
          tester,
          subscription: _buildSubscription(
            id: 's',
            planId: 'monthly',
            planName: 'Monthly',
            status: SubscriptionStatus.active,
            provider: provider,
          ),
        );
        expect(enabledPlans(tester), expected, reason: provider);
      }
    });

    testWidgets('leads to whoever bills the subscription', (tester) async {
      for (final (provider, label) in [
        ('APPLE', 'Manage in the App Store'),
        ('GOOGLE', 'Manage in Google Play'),
        ('STRIPE', 'Cancel subscription'),
      ]) {
        Subscription? managed;
        await pump(
          tester,
          subscription: _buildSubscription(
            id: provider,
            planId: 'monthly',
            planName: 'Monthly',
            status: SubscriptionStatus.active,
            provider: provider,
          ),
          onManage: (subscription) => managed = subscription,
        );
        await tester.tap(find.text(label));
        expect(managed?.id, provider);
      }
    });

    testWidgets(
      'an overdue subscription remains manageable after access expires',
      (tester) async {
        await pump(
          tester,
          subscription: _buildSubscription(
            id: 'overdue',
            planId: 'monthly',
            planName: 'Monthly',
            status: SubscriptionStatus.pastDue,
            isEntitled: false,
          ),
        );
        expect(find.text('No Active Subscription'), findsOneWidget);
        expect(find.text('Cancel subscription'), findsOneWidget);
        expect(find.text('Pay now'), findsOneWidget);
      },
    );

    testWidgets('a fixed admin grant has an end date and no renewal', (
      tester,
    ) async {
      await pump(
        tester,
        subscription: _buildSubscription(
          id: 'grant',
          planId: 'monthly',
          planName: 'Monthly',
          status: SubscriptionStatus.active,
          provider: 'ADMIN',
        ),
      );
      expect(find.textContaining('Ends on'), findsOneWidget);
      expect(find.textContaining('Renews on'), findsNothing);
      expect(find.text('Cancel subscription'), findsNothing);
    });

    testWidgets('a grace period keeps access and asks for a new card', (
      tester,
    ) async {
      await pump(
        tester,
        subscription: _buildSubscription(
          id: 's',
          planId: 'monthly',
          planName: 'Monthly',
          status: SubscriptionStatus.pastDue,
        ),
      );
      expect(find.text('Active Subscription'), findsOneWidget);
      expect(find.textContaining('Payment failed'), findsOneWidget);
    });
  });
}
