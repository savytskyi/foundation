import 'dart:async';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_event.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/screens/subscription/payments_list_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockSubscriptionBloc
    extends MockBloc<SubscriptionEvent, SubscriptionState>
    implements SubscriptionBloc {}

class FakeSubscriptionEvent extends Fake implements SubscriptionEvent {}

void main() {
  final user = User(id: 'user-1', name: 'Test User', email: 'test@example.com');

  setUpAll(() {
    registerFallbackValue(FakeSubscriptionEvent());
  });

  void stubAuthBloc(MockAuthBloc authBloc, AuthState state) {
    when(() => authBloc.state).thenReturn(state);
    whenListen(authBloc, const Stream<AuthState>.empty(), initialState: state);
  }

  void stubSubscriptionBloc(
    MockSubscriptionBloc subscriptionBloc, {
    required SubscriptionState initialState,
    Stream<SubscriptionState> stream = const Stream<SubscriptionState>.empty(),
  }) {
    when(() => subscriptionBloc.state).thenReturn(initialState);
    whenListen(subscriptionBloc, stream, initialState: initialState);
  }

  PaymentMethod paymentMethod({
    String id = 'payment-1',
    bool isDefault = false,
  }) {
    return PaymentMethod(
      id: id,
      userId: 'user-1',
      brand: 'Visa',
      last4: '4242',
      expiryMonth: '12',
      expiryYear: '2030',
      isDefault: isDefault,
      stripePaymentMethodId: id,
    );
  }

  Widget buildSubject({
    required AuthBloc authBloc,
    required SubscriptionBloc subscriptionBloc,
  }) {
    final router = GoRouter(
      initialLocation: '/payments',
      routes: [
        GoRoute(
          path: '/payments',
          builder: (context, state) => const PaymentsListScreen(),
        ),
        GoRoute(
          path: '/home/payments/add',
          builder: (context, state) =>
              const Scaffold(body: Text('Add Payment Route')),
        ),
      ],
    );

    return MultiBlocProvider(
      providers: [
        BlocProvider<AuthBloc>.value(value: authBloc),
        BlocProvider<SubscriptionBloc>.value(value: subscriptionBloc),
      ],
      child: MaterialApp.router(routerConfig: router),
    );
  }

  testWidgets('loads payment methods for authenticated users', (tester) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionLoading(),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    verify(
      () => subscriptionBloc.add(
        const LoadUserSubscriptionDataEvent(userId: 'user-1'),
      ),
    ).called(1);
    expect(find.text('Loading payment methods...'), findsOneWidget);
  });

  testWidgets('shows stripe unavailable and error retry states', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionLoaded(
        isInitialized: true,
        isStripeAvailable: false,
      ),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );
    expect(find.text('Add Payment Method'), findsNothing);
    expect(
      find.text('Adding cards is unavailable for this deployment.'),
      findsOneWidget,
    );

    final errorBloc = MockSubscriptionBloc();
    stubSubscriptionBloc(
      errorBloc,
      initialState: const SubscriptionError(message: 'Payments failed'),
    );
    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: errorBloc),
    );

    expect(find.text('Payments failed'), findsWidgets);
    await tester.tap(find.text('Try Again'));
    await tester.pump();
    verify(
      () =>
          errorBloc.add(const LoadUserSubscriptionDataEvent(userId: 'user-1')),
    ).called(2);
  });

  testWidgets('handles loaded payment method actions and add route', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: SubscriptionLoaded(
        isInitialized: true,
        isStripeAvailable: true,
        paymentMethods: [
          paymentMethod(id: 'payment-1', isDefault: true),
          paymentMethod(id: 'payment-2'),
        ],
      ),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    expect(find.text('Payment Methods'), findsOneWidget);
    expect(find.text('Visa •••• 4242'), findsNWidgets(2));

    await tester.tap(find.byTooltip('Set as default'));
    await tester.pump();
    verify(
      () => subscriptionBloc.add(
        const SetDefaultPaymentMethodEvent(paymentMethodId: 'payment-2'),
      ),
    ).called(1);

    await tester.tap(find.byTooltip('Remove').first);
    await tester.pumpAndSettle();
    expect(find.text('Remove Payment Method'), findsOneWidget);

    await tester.tap(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.widgetWithText(TextButton, 'Remove'),
      ),
    );
    await tester.pumpAndSettle();
    verify(
      () => subscriptionBloc.add(
        const RemovePaymentMethodEvent(paymentMethodId: 'payment-1'),
      ),
    ).called(1);

    await tester.tap(
      find.widgetWithText(FloatingActionButton, 'Add Payment Method'),
    );
    await tester.pumpAndSettle();
    expect(find.text('Add Payment Route'), findsOneWidget);
  });

  testWidgets('cancels remove confirmation without dispatching removal', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: SubscriptionLoaded(
        isInitialized: true,
        isStripeAvailable: true,
        paymentMethods: [paymentMethod(id: 'payment-1')],
      ),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    await tester.tap(find.byTooltip('Remove'));
    await tester.pumpAndSettle();
    expect(find.text('Remove Payment Method'), findsOneWidget);

    await tester.tap(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.widgetWithText(TextButton, 'Cancel'),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Remove Payment Method'), findsNothing);
    verifyNever(
      () => subscriptionBloc.add(
        const RemovePaymentMethodEvent(paymentMethodId: 'payment-1'),
      ),
    );
  });

  testWidgets('shows listener errors and accepts loaded updates', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();
    final controller = StreamController<SubscriptionState>();
    addTearDown(controller.close);
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionLoading(),
      stream: controller.stream,
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    controller.add(const SubscriptionError(message: 'Card service down'));
    await tester.pump();

    expect(find.text('Card service down'), findsWidgets);

    controller.add(
      SubscriptionLoaded(
        isInitialized: true,
        isStripeAvailable: true,
        paymentMethods: [paymentMethod(id: 'payment-1')],
      ),
    );
    await tester.pump();

    expect(find.text('Payment Methods'), findsOneWidget);
    expect(find.text('Visa •••• 4242'), findsOneWidget);
  });

  testWidgets('shows loading for payment loading and unauthenticated retry', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();
    stubAuthBloc(authBloc, const AuthUnauthenticated());
    stubSubscriptionBloc(
      subscriptionBloc,
      initialState: const SubscriptionPaymentLoading(
        previousState: SubscriptionLoaded(isInitialized: true),
      ),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    expect(find.text('Loading payment methods...'), findsOneWidget);
    verifyNever(() => subscriptionBloc.add(any()));
  });
}
