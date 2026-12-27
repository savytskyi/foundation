import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_event.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/models/subscription_plan_model.dart';
import 'package:flutter_app/screens/subscription/bloc_subscriptions_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';

class MockSubscriptionBloc
    extends MockBloc<SubscriptionEvent, SubscriptionState>
    implements SubscriptionBloc {}

class FakeSubscriptionEvent extends Fake implements SubscriptionEvent {}

void main() {
  setUpAll(() {
    registerFallbackValue(FakeSubscriptionEvent());
  });

  final loadedState = SubscriptionLoaded(
    isInitialized: true,
    isStripeAvailable: true,
    plans: [
      SubscriptionPlan(
        id: 'plan-pro',
        name: 'Pro',
        description: 'Pro features',
        priceCents: 1299,
        currency: 'USD',
        interval: 'month',
      ),
    ],
    paymentMethods: [
      PaymentMethod(
        id: 'payment-1',
        userId: 'user-1',
        brand: 'Visa',
        last4: '4242',
        expiryMonth: '12',
        expiryYear: '2030',
        isDefault: true,
        stripePaymentMethodId: 'pm_123',
      ),
    ],
  );

  void stubSubscriptionBloc(
    MockSubscriptionBloc subscriptionBloc, {
    required SubscriptionState initialState,
    Stream<SubscriptionState> stream = const Stream<SubscriptionState>.empty(),
  }) {
    when(() => subscriptionBloc.state).thenReturn(initialState);
    whenListen(subscriptionBloc, stream, initialState: initialState);
  }

  Widget buildSubject(SubscriptionBloc subscriptionBloc) {
    return BlocProvider<SubscriptionBloc>.value(
      value: subscriptionBloc,
      child: const MaterialApp(home: BlocSubscriptionsScreen(userId: 'user-1')),
    );
  }

  testWidgets('loads user subscription data on mount', (tester) async {
    final subscriptionBloc = MockSubscriptionBloc();
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionLoading(),
    );

    await tester.pumpWidget(buildSubject(subscriptionBloc));

    verify(
      () => subscriptionBloc.add(
        const LoadUserSubscriptionDataEvent(userId: 'user-1'),
      ),
    ).called(1);
    expect(find.text('Loading subscriptions...'), findsOneWidget);
  });

  testWidgets('refreshes restores and subscribes from loaded state', (
    tester,
  ) async {
    final subscriptionBloc = MockSubscriptionBloc();
    stubSubscriptionBloc(subscriptionBloc, initialState: loadedState);

    await tester.pumpWidget(buildSubject(subscriptionBloc));

    expect(find.text('Subscriptions'), findsOneWidget);
    expect(find.text('Pro'), findsOneWidget);
    expect(find.text('Visa •••• 4242'), findsOneWidget);

    await tester.tap(find.byTooltip('Refresh subscriptions'));
    await tester.pump();
    verify(
      () => subscriptionBloc.add(const SyncSubscriptionsEvent()),
    ).called(1);

    await tester.ensureVisible(find.text('Restore Purchases'));
    await tester.tap(find.text('Restore Purchases'));
    await tester.pump();
    verify(
      () => subscriptionBloc.add(const RestorePurchasesEvent(userId: 'user-1')),
    ).called(1);

    await tester.ensureVisible(
      find.widgetWithText(ElevatedButton, 'Subscribe'),
    );
    await tester.tap(find.widgetWithText(ElevatedButton, 'Subscribe'));
    await tester.pump();
    verify(
      () => subscriptionBloc.add(
        const SubscribeEvent(
          userId: 'user-1',
          planId: 'plan-pro',
          paymentMethodId: 'pm_123',
          paymentMethodType: PaymentMethodType.stripe,
        ),
      ),
    ).called(1);

    await tester.tap(find.widgetWithText(FloatingActionButton, 'Restore'));
    await tester.pump();
    verify(
      () => subscriptionBloc.add(const RestorePurchasesEvent(userId: 'user-1')),
    ).called(1);
  });

  testWidgets('shows refresh action while syncing and error retry', (
    tester,
  ) async {
    final subscriptionBloc = MockSubscriptionBloc();
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: SubscriptionSyncing(previousState: loadedState),
      stream: Stream<SubscriptionState>.fromIterable([
        const SubscriptionError(message: 'Unable to load'),
      ]),
    );

    await tester.pumpWidget(buildSubject(subscriptionBloc));

    expect(find.text('Syncing subscriptions...'), findsOneWidget);
    await tester.tap(find.byTooltip('Refresh subscriptions'));
    await tester.pump();
    verify(
      () => subscriptionBloc.add(const SyncSubscriptionsEvent()),
    ).called(1);

    await tester.pump();
    expect(find.text('Unable to load'), findsOneWidget);

    await tester.tap(find.text('Retry'));
    await tester.pump();
    verify(
      () => subscriptionBloc.add(
        const LoadUserSubscriptionDataEvent(userId: 'user-1'),
      ),
    ).called(2);
  });

  testWidgets('renders transitional subscription states', (tester) async {
    final subscriptionBloc = MockSubscriptionBloc();
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: SubscriptionSubscribing(previousState: loadedState),
    );

    await tester.pumpWidget(buildSubject(subscriptionBloc));
    expect(find.text('Processing subscription...'), findsOneWidget);

    final cancellingBloc = MockSubscriptionBloc();
    stubSubscriptionBloc(
      cancellingBloc,
      initialState: SubscriptionCancelling(previousState: loadedState),
    );
    await tester.pumpWidget(buildSubject(cancellingBloc));
    expect(find.text('Cancelling subscription...'), findsOneWidget);

    final paymentBloc = MockSubscriptionBloc();
    stubSubscriptionBloc(
      paymentBloc,
      initialState: SubscriptionPaymentLoading(previousState: loadedState),
    );
    await tester.pumpWidget(buildSubject(paymentBloc));
    expect(find.text('Processing payment...'), findsOneWidget);

    final initialBloc = MockSubscriptionBloc();
    stubSubscriptionBloc(
      initialBloc,
      initialState: const SubscriptionInitial(),
    );
    await tester.pumpWidget(buildSubject(initialBloc));
    expect(find.text('Processing payment...'), findsNothing);
    expect(find.byType(FloatingActionButton), findsNothing);
  });
}
