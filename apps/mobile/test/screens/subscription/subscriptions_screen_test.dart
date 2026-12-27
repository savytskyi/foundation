import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_event.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/screens/subscription/subscriptions_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockSubscriptionBloc
    extends MockBloc<SubscriptionEvent, SubscriptionState>
    implements SubscriptionBloc {}

class FakeSubscriptionEvent extends Fake implements SubscriptionEvent {}

void main() {
  setUpAll(() {
    registerFallbackValue(FakeSubscriptionEvent());
  });

  void stubAuthBloc(MockAuthBloc authBloc, AuthState state) {
    when(() => authBloc.state).thenReturn(state);
    whenListen(authBloc, const Stream<AuthState>.empty(), initialState: state);
  }

  void stubSubscriptionBloc(MockSubscriptionBloc subscriptionBloc) {
    when(() => subscriptionBloc.state).thenReturn(const SubscriptionInitial());
    whenListen(
      subscriptionBloc,
      const Stream<SubscriptionState>.empty(),
      initialState: const SubscriptionInitial(),
    );
  }

  Widget buildSubject({
    required AuthBloc authBloc,
    required SubscriptionBloc subscriptionBloc,
  }) {
    return MultiBlocProvider(
      providers: [
        BlocProvider<AuthBloc>.value(value: authBloc),
        BlocProvider<SubscriptionBloc>.value(value: subscriptionBloc),
      ],
      child: const MaterialApp(home: SubscriptionsScreen()),
    );
  }

  testWidgets('passes the authenticated user id into the subscription flow', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();

    stubAuthBloc(
      authBloc,
      AuthAuthenticated(
        user: User(id: 'user-1', name: 'Test User', email: 'test@example.com'),
      ),
    );
    stubSubscriptionBloc(subscriptionBloc);

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    verify(
      () => subscriptionBloc.add(
        const LoadUserSubscriptionDataEvent(userId: 'user-1'),
      ),
    ).called(1);
  });

  testWidgets('uses an empty user id when auth state is not authenticated', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final subscriptionBloc = MockSubscriptionBloc();

    stubAuthBloc(authBloc, const AuthUnauthenticated());
    stubSubscriptionBloc(subscriptionBloc);

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, subscriptionBloc: subscriptionBloc),
    );

    verify(
      () =>
          subscriptionBloc.add(const LoadUserSubscriptionDataEvent(userId: '')),
    ).called(1);
  });
}
