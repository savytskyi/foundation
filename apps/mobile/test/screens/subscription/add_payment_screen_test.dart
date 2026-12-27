import 'dart:async';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_event.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/screens/subscription/add_payment_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_stripe/flutter_stripe.dart'
    show CardField, CardFieldInputDetails;
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockSubscriptionBloc
    extends MockBloc<SubscriptionEvent, SubscriptionState>
    implements SubscriptionBloc {}

class FakeAuthEvent extends Fake implements AuthEvent {}

class FakeSubscriptionEvent extends Fake implements SubscriptionEvent {}

void main() {
  final authenticatedState = AuthAuthenticated(
    user: User(id: 'user-1', name: 'Test User', email: 'test@example.com'),
  );

  setUpAll(() {
    registerFallbackValue(FakeAuthEvent());
    registerFallbackValue(FakeSubscriptionEvent());
  });

  void stubAuthBloc(MockAuthBloc authBloc) {
    when(() => authBloc.state).thenReturn(authenticatedState);
    whenListen(
      authBloc,
      const Stream<AuthState>.empty(),
      initialState: authenticatedState,
    );
  }

  void stubSubscriptionBloc(
    MockSubscriptionBloc subscriptionBloc, {
    required SubscriptionState initialState,
    Stream<SubscriptionState> stream = const Stream<SubscriptionState>.empty(),
  }) {
    when(() => subscriptionBloc.state).thenReturn(initialState);
    whenListen(subscriptionBloc, stream, initialState: initialState);
  }

  Widget buildSubject({
    required AuthBloc authBloc,
    required SubscriptionBloc subscriptionBloc,
  }) {
    return MaterialApp(
      home: MultiBlocProvider(
        providers: [
          BlocProvider<AuthBloc>.value(value: authBloc),
          BlocProvider<SubscriptionBloc>.value(value: subscriptionBloc),
        ],
        child: const AddPaymentScreen(),
      ),
    );
  }

  Widget buildRoutedSubject({
    required AuthBloc authBloc,
    required SubscriptionBloc subscriptionBloc,
  }) {
    final router = GoRouter(
      initialLocation: '/add-payment',
      routes: [
        GoRoute(
          path: '/add-payment',
          builder: (context, state) => MultiBlocProvider(
            providers: [
              BlocProvider<AuthBloc>.value(value: authBloc),
              BlocProvider<SubscriptionBloc>.value(value: subscriptionBloc),
            ],
            child: const AddPaymentScreen(),
          ),
        ),
        GoRoute(
          path: '/home/payments',
          builder: (context, state) =>
              const Scaffold(body: Text('Payments destination')),
        ),
      ],
    );

    return MaterialApp.router(routerConfig: router);
  }

  testWidgets('loads subscription data when opened without a loaded state', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();

    stubAuthBloc(authBloc);
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionInitial(),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    verify(
      () => subscriptionBloc.add(
        const LoadUserSubscriptionDataEvent(userId: 'user-1'),
      ),
    ).called(1);
    expect(find.text('Loading payment options...'), findsOneWidget);
  });

  testWidgets('does not treat the initial load as a successful add', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();

    stubAuthBloc(authBloc);
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionInitial(),
      stream: Stream<SubscriptionState>.fromIterable([
        const SubscriptionLoading(),
        const SubscriptionLoaded(isInitialized: true, isStripeAvailable: false),
      ]),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );
    await tester.pump();
    await tester.pump();

    expect(tester.takeException(), isNull);
    expect(find.text('Payment method added successfully'), findsNothing);
    expect(
      find.text('Card payments are not available on this platform.'),
      findsOneWidget,
    );
  });

  testWidgets('shows an error state and allows retrying the load', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();

    stubAuthBloc(authBloc);
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionError(message: 'Network failed'),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    expect(find.text('Subscription Error'), findsOneWidget);
    expect(find.text('Network failed'), findsOneWidget);

    await tester.tap(find.text('Retry'));
    await tester.pump();

    verify(
      () => subscriptionBloc.add(
        const LoadUserSubscriptionDataEvent(userId: 'user-1'),
      ),
    ).called(2);
  });

  testWidgets('uses previous loaded state while subscriptions are syncing', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();
    const loadedState = SubscriptionLoaded(
      isInitialized: true,
      isStripeAvailable: false,
    );

    stubAuthBloc(authBloc);
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionSyncing(previousState: loadedState),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    verifyNever(
      () => subscriptionBloc.add(
        const LoadUserSubscriptionDataEvent(userId: 'user-1'),
      ),
    );
    expect(
      find.text('Card payments are not available on this platform.'),
      findsOneWidget,
    );
  });

  testWidgets('renders Stripe card form and default checkbox when available', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();

    stubAuthBloc(authBloc);
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionLoaded(
        isInitialized: true,
        isStripeAvailable: true,
      ),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    expect(find.text('Secure Card Payment'), findsOneWidget);
    expect(
      find.text(
        'Card details are collected by Stripe and are never handled by the app.',
      ),
      findsOneWidget,
    );
    expect(find.text('Set as default payment method'), findsOneWidget);
    expect(tester.widget<Checkbox>(find.byType(Checkbox)).value, isTrue);

    tester.widget<Checkbox>(find.byType(Checkbox)).onChanged!(false);
    await tester.pump();

    expect(tester.widget<Checkbox>(find.byType(Checkbox)).value, isFalse);
    expect(
      tester
          .widget<ElevatedButton>(
            find.widgetWithText(ElevatedButton, 'Add Payment Method'),
          )
          .onPressed,
      isNull,
    );
  });

  testWidgets('uses previous loaded state during payment loading', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();
    const loadedState = SubscriptionLoaded(
      isInitialized: true,
      isStripeAvailable: false,
    );

    stubAuthBloc(authBloc);
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionPaymentLoading(
        previousState: loadedState,
      ),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    expect(
      find.text('Card payments are not available on this platform.'),
      findsOneWidget,
    );
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
  });

  testWidgets('adds a Stripe payment method with the current defaults', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();

    stubAuthBloc(authBloc);
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionLoaded(
        isInitialized: true,
        isStripeAvailable: true,
      ),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    tester.widget<Checkbox>(find.byType(Checkbox)).onChanged!(false);
    tester.widget<CardField>(find.byType(CardField)).onCardChanged!(
      const CardFieldInputDetails(complete: true),
    );
    await tester.pump();

    expect(
      tester
          .widget<ElevatedButton>(
            find.widgetWithText(ElevatedButton, 'Add Payment Method'),
          )
          .onPressed,
      isNotNull,
    );

    await tester.tap(find.widgetWithText(ElevatedButton, 'Add Payment Method'));
    await tester.pump();

    final event =
        verify(() => subscriptionBloc.add(captureAny())).captured.single
            as AddPaymentMethodWithUIEvent;
    expect(event.userId, 'user-1');
    expect(event.isDefault, isFalse);
  });

  testWidgets(
    'rejects a stale add action when card details become incomplete',
    (tester) async {
      final authBloc = MockAuthBloc();
      final subscriptionBloc = MockSubscriptionBloc();

      stubAuthBloc(authBloc);
      stubSubscriptionBloc(
        subscriptionBloc,
        initialState: const SubscriptionLoaded(
          isInitialized: true,
          isStripeAvailable: true,
        ),
      );

      await tester.pumpWidget(
        buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
      );

      tester.widget<CardField>(find.byType(CardField)).onCardChanged!(
        const CardFieldInputDetails(complete: true),
      );
      await tester.pump();
      final addPayment = tester
          .widget<ElevatedButton>(
            find.widgetWithText(ElevatedButton, 'Add Payment Method'),
          )
          .onPressed;
      expect(addPayment, isNotNull);

      tester.widget<CardField>(find.byType(CardField)).onCardChanged!(
        const CardFieldInputDetails(complete: false),
      );
      await tester.pump();

      addPayment!();
      await tester.pump();

      expect(
        find.descendant(
          of: find.byType(SnackBar),
          matching: find.text('Please enter complete card details'),
        ),
        findsOneWidget,
      );
      verifyNever(() => subscriptionBloc.add(any()));
    },
  );

  testWidgets('shows subscription errors after an add payment attempt', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();
    final stateController = StreamController<SubscriptionState>();
    addTearDown(stateController.close);

    stubAuthBloc(authBloc);
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionLoaded(
        isInitialized: true,
        isStripeAvailable: true,
      ),
      stream: stateController.stream,
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    tester.widget<CardField>(find.byType(CardField)).onCardChanged!(
      const CardFieldInputDetails(complete: true),
    );
    await tester.pump();

    await tester.tap(find.widgetWithText(ElevatedButton, 'Add Payment Method'));
    await tester.pump();
    stateController.add(const SubscriptionError(message: 'Card declined'));
    await tester.pump();

    expect(
      find.descendant(
        of: find.byType(SnackBar),
        matching: find.text('Card declined'),
      ),
      findsOneWidget,
    );
  });

  testWidgets(
    'retries attachment of the verified card without asking for details again',
    (tester) async {
      final authBloc = MockAuthBloc();
      final subscriptionBloc = MockSubscriptionBloc();
      final states = StreamController<SubscriptionState>();
      addTearDown(states.close);
      const loaded = SubscriptionLoaded(
        isInitialized: true,
        isStripeAvailable: true,
      );
      stubAuthBloc(authBloc);
      stubSubscriptionBloc(
        subscriptionBloc,
        initialState: loaded,
        stream: states.stream,
      );
      await tester.pumpWidget(
        buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
      );

      tester.widget<CardField>(find.byType(CardField)).onCardChanged!(
        const CardFieldInputDetails(complete: true),
      );
      await tester.pump();
      await tester.tap(
        find.widgetWithText(ElevatedButton, 'Add Payment Method'),
      );
      states.add(
        const SubscriptionError(
          message: 'Connection lost',
          retryCardAttachment: true,
        ),
      );
      states.add(loaded);
      await tester.pump();
      expect(find.byType(CardField), findsNothing);
      await tester.tap(
        find.widgetWithText(ElevatedButton, 'Retry saving card'),
      );

      final dispatched = verify(
        () => subscriptionBloc.add(captureAny()),
      ).captured.whereType<AddPaymentMethodWithUIEvent>().toList();
      expect(dispatched.map((event) => event.reuseConfirmedCard), [
        false,
        true,
      ]);
    },
  );

  testWidgets('navigates to payments after a successful add payment attempt', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();
    final stateController = StreamController<SubscriptionState>();
    addTearDown(stateController.close);

    stubAuthBloc(authBloc);
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionLoaded(
        isInitialized: true,
        isStripeAvailable: true,
      ),
      stream: stateController.stream,
    );

    await tester.pumpWidget(
      buildRoutedSubject(
        authBloc: authBloc,
        subscriptionBloc: subscriptionBloc,
      ),
    );

    tester.widget<CardField>(find.byType(CardField)).onCardChanged!(
      const CardFieldInputDetails(complete: true),
    );
    await tester.pump();

    await tester.tap(find.widgetWithText(ElevatedButton, 'Add Payment Method'));
    await tester.pump();
    stateController.add(
      const SubscriptionLoaded(isInitialized: true, isStripeAvailable: true),
    );
    await tester.pumpAndSettle();

    expect(find.text('Payment method added successfully'), findsOneWidget);
    expect(find.text('Payments destination'), findsOneWidget);
  });

  testWidgets('uses previous loaded state while a subscription is starting', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();
    const loadedState = SubscriptionLoaded(
      isInitialized: true,
      isStripeAvailable: false,
    );

    stubAuthBloc(authBloc);
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionSubscribing(previousState: loadedState),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    verifyNever(
      () => subscriptionBloc.add(
        const LoadUserSubscriptionDataEvent(userId: 'user-1'),
      ),
    );
    expect(
      find.text('Card payments are not available on this platform.'),
      findsOneWidget,
    );
  });

  testWidgets('uses previous loaded state while a subscription is cancelling', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();
    const loadedState = SubscriptionLoaded(
      isInitialized: true,
      isStripeAvailable: false,
    );

    stubAuthBloc(authBloc);
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionCancelling(previousState: loadedState),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    verifyNever(
      () => subscriptionBloc.add(
        const LoadUserSubscriptionDataEvent(userId: 'user-1'),
      ),
    );
    expect(
      find.text('Card payments are not available on this platform.'),
      findsOneWidget,
    );
  });
}
