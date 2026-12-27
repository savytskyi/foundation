import 'dart:async';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/profile/profile_bloc.dart';
import 'package:flutter_app/blocs/profile/profile_event.dart';
import 'package:flutter_app/blocs/profile/profile_state.dart';
import 'package:flutter_app/blocs/store/store_bloc.dart';
import 'package:flutter_app/blocs/store/store_event.dart';
import 'package:flutter_app/blocs/store/store_state.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_event.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/widgets/auth/auth_subscription_reset_listener.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockSubscriptionBloc
    extends MockBloc<SubscriptionEvent, SubscriptionState>
    implements SubscriptionBloc {}

class FakeAuthEvent extends Fake implements AuthEvent {}

class FakeSubscriptionEvent extends Fake implements SubscriptionEvent {}

class MockStoreBloc extends MockBloc<StoreEvent, StoreState>
    implements StoreBloc {}

class MockProfileBloc extends MockBloc<ProfileEvent, ProfileState>
    implements ProfileBloc {}

void main() {
  late MockAuthBloc authBloc;
  late MockSubscriptionBloc subscriptionBloc;
  late MockStoreBloc storeBloc;
  late MockProfileBloc profileBloc;
  late StreamController<AuthState> authStates;

  AuthAuthenticated signedIn(String id) => AuthAuthenticated(
    user: User(id: id, name: id),
  );

  setUpAll(() {
    registerFallbackValue(FakeAuthEvent());
    registerFallbackValue(FakeSubscriptionEvent());
  });

  Future<void> pumpListener(WidgetTester tester, AuthState initial) async {
    authBloc = MockAuthBloc();
    subscriptionBloc = MockSubscriptionBloc();
    storeBloc = MockStoreBloc();
    profileBloc = MockProfileBloc();
    authStates = StreamController<AuthState>.broadcast();
    addTearDown(authStates.close);
    whenListen(authBloc, authStates.stream, initialState: initial);
    whenListen(
      subscriptionBloc,
      const Stream<SubscriptionState>.empty(),
      initialState: const SubscriptionInitial(),
    );
    whenListen(
      storeBloc,
      const Stream<StoreState>.empty(),
      initialState: StoreInitial(),
    );
    whenListen(
      profileBloc,
      const Stream<ProfileState>.empty(),
      initialState: const ProfileInitial(),
    );
    await tester.pumpWidget(
      MultiBlocProvider(
        providers: [
          BlocProvider<AuthBloc>.value(value: authBloc),
          BlocProvider<SubscriptionBloc>.value(value: subscriptionBloc),
          BlocProvider<StoreBloc>.value(value: storeBloc),
          BlocProvider<ProfileBloc>.value(value: profileBloc),
        ],
        child: const AuthSubscriptionResetListener(
          minimumRefreshInterval: Duration.zero,
          child: SizedBox.shrink(),
        ),
      ),
    );
  }

  Future<void> become(WidgetTester tester, AuthState state) async {
    authStates.add(state);
    await tester.pump();
  }

  void verifyForgotten(int times) {
    verify(
      () => subscriptionBloc.add(const ResetSubscriptionStateEvent()),
    ).called(times);
    verify(() => storeBloc.add(const StoreResetRequested())).called(times);
    verify(() => profileBloc.add(const ResetProfileEvent())).called(times);
  }

  testWidgets('forgets account data on sign-out', (tester) async {
    await pumpListener(tester, signedIn('a'));

    await become(tester, const AuthUnauthenticated());

    verifyForgotten(1);
  });

  testWidgets('loads subscriptions once per account', (tester) async {
    await pumpListener(tester, const AuthInitial());

    await become(tester, signedIn('a'));
    // A refreshed profile is still the same account.
    await become(tester, signedIn('a'));

    verify(
      () => subscriptionBloc.add(
        const LoadUserSubscriptionDataEvent(userId: 'a'),
      ),
    ).called(1);
    verifyNever(
      () => subscriptionBloc.add(const ResetSubscriptionStateEvent()),
    );
  });

  testWidgets('forgets the previous account when it is replaced', (
    tester,
  ) async {
    await pumpListener(tester, const AuthInitial());

    await become(tester, signedIn('a'));
    await become(tester, signedIn('b'));

    verifyForgotten(1);
    verify(
      () => subscriptionBloc.add(
        const LoadUserSubscriptionDataEvent(userId: 'b'),
      ),
    ).called(1);
  });

  testWidgets('refreshes silently when the app returns', (tester) async {
    await pumpListener(tester, signedIn('a'));

    for (final state in [
      AppLifecycleState.inactive,
      AppLifecycleState.hidden,
      AppLifecycleState.paused,
      AppLifecycleState.hidden,
      AppLifecycleState.inactive,
      AppLifecycleState.resumed,
    ]) {
      tester.binding.handleAppLifecycleStateChanged(state);
    }

    verify(() => authBloc.add(const RefreshCurrentUserEvent())).called(1);
    verify(
      () => subscriptionBloc.add(
        const LoadUserSubscriptionDataEvent(userId: 'a', silent: true),
      ),
    ).called(1);
  });
}
