import 'dart:async';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/screens/auth/email_verification_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockAuthRepository extends Mock implements AuthRepository {}

void main() {
  late MockAuthBloc authBloc;
  late MockAuthRepository authRepository;

  Widget buildSubject({String? token}) {
    return RepositoryProvider<AuthRepository>.value(
      value: authRepository,
      child: BlocProvider<AuthBloc>.value(
        value: authBloc,
        child: MaterialApp(home: EmailVerificationScreen(token: token)),
      ),
    );
  }

  Widget buildRouterSubject({String? token}) {
    final router = GoRouter(
      initialLocation: '/',
      routes: [
        GoRoute(
          path: '/',
          builder: (context, state) => EmailVerificationScreen(token: token),
        ),
        GoRoute(
          path: '/home',
          builder: (context, state) => const Scaffold(body: Text('Home route')),
        ),
      ],
    );
    addTearDown(router.dispose);

    return RepositoryProvider<AuthRepository>.value(
      value: authRepository,
      child: BlocProvider<AuthBloc>.value(
        value: authBloc,
        child: MaterialApp.router(routerConfig: router),
      ),
    );
  }

  void stubAuthState(AuthState state) {
    when(() => authBloc.state).thenReturn(state);
    whenListen(authBloc, Stream<AuthState>.empty(), initialState: state);
  }

  User unverifiedUser() {
    return User(
      id: 'user-1',
      name: 'Test User',
      email: 'test@example.com',
      emailVerified: false,
    );
  }

  setUp(() {
    authBloc = MockAuthBloc();
    authRepository = MockAuthRepository();
  });

  testWidgets('verifies token, refreshes user, and shows success', (
    tester,
  ) async {
    stubAuthState(const AuthUnauthenticated());
    when(
      () => authRepository.verifyEmailFromToken('token'),
    ).thenAnswer((_) async => true);

    await tester.pumpWidget(buildSubject(token: 'token'));
    await tester.pump();

    expect(find.text('Email Verified!'), findsOneWidget);
    verify(() => authRepository.verifyEmailFromToken('token')).called(1);
    verify(() => authBloc.add(const RefreshCurrentUserEvent())).called(1);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump(const Duration(seconds: 2));
  });

  testWidgets('navigates home after a verified token delay', (tester) async {
    stubAuthState(const AuthUnauthenticated());
    when(
      () => authRepository.verifyEmailFromToken('token'),
    ).thenAnswer((_) async => true);

    await tester.pumpWidget(buildRouterSubject(token: 'token'));
    await tester.pump();

    expect(find.text('Email Verified!'), findsOneWidget);

    await tester.pump(const Duration(seconds: 2));
    await tester.pumpAndSettle();

    expect(find.text('Home route'), findsOneWidget);
  });

  testWidgets('shows an error when token verification returns false', (
    tester,
  ) async {
    stubAuthState(const AuthUnauthenticated());
    when(
      () => authRepository.verifyEmailFromToken('token'),
    ).thenAnswer((_) async => false);

    await tester.pumpWidget(buildSubject(token: 'token'));
    await tester.pump();

    expect(find.text('Verification Failed'), findsOneWidget);
    expect(
      find.text('Email verification failed. Please try again.'),
      findsOneWidget,
    );
    verifyNever(() => authBloc.add(const RefreshCurrentUserEvent()));
  });

  testWidgets('retries token verification after a repository exception', (
    tester,
  ) async {
    var attempts = 0;
    stubAuthState(const AuthUnauthenticated());
    when(() => authRepository.verifyEmailFromToken('token')).thenAnswer((_) {
      attempts += 1;
      if (attempts == 1) {
        throw Exception('network unavailable');
      }
      return Future.value(true);
    });

    await tester.pumpWidget(buildSubject(token: 'token'));
    await tester.pump();

    expect(find.text('Verification Failed'), findsOneWidget);
    expect(find.text('network unavailable'), findsOneWidget);

    await tester.tap(find.text('Try Again'));
    await tester.pump();
    await tester.pump();

    expect(find.text('Email Verified!'), findsOneWidget);
    verify(() => authRepository.verifyEmailFromToken('token')).called(2);
    verify(() => authBloc.add(const RefreshCurrentUserEvent())).called(1);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump(const Duration(seconds: 2));
  });

  testWidgets('resends verification email from the pending screen', (
    tester,
  ) async {
    stubAuthState(AuthAuthenticated(user: unverifiedUser()));
    when(
      () => authRepository.resendVerificationEmail(),
    ).thenAnswer((_) async {});

    await tester.pumpWidget(buildSubject());

    expect(find.text('Verify Your Email'), findsOneWidget);

    await tester.tap(find.text('Resend Verification Email'));
    await tester.pump();

    verify(() => authRepository.resendVerificationEmail()).called(1);
    expect(
      find.text('Verification email sent! Please check your inbox.'),
      findsOneWidget,
    );
  });

  testWidgets('shows an error when resending verification email fails', (
    tester,
  ) async {
    stubAuthState(AuthAuthenticated(user: unverifiedUser()));
    when(() => authRepository.resendVerificationEmail()).thenAnswer((_) async {
      throw Exception('smtp unavailable');
    });

    await tester.pumpWidget(buildSubject());

    await tester.tap(find.text('Resend Verification Email'));
    await tester.pump();

    expect(find.text('Verification Failed'), findsOneWidget);
    expect(find.text('smtp unavailable'), findsOneWidget);
  });

  testWidgets('refreshes the current user from the pending screen', (
    tester,
  ) async {
    stubAuthState(AuthAuthenticated(user: unverifiedUser()));

    await tester.pumpWidget(buildSubject());

    await tester.tap(find.text('I\'ve Verified - Refresh'));
    await tester.pump();

    verify(() => authBloc.add(const RefreshCurrentUserEvent())).called(1);
  });

  testWidgets('shows generic pending copy when no email is available', (
    tester,
  ) async {
    stubAuthState(const AuthUnauthenticated());

    await tester.pumpWidget(buildSubject());

    expect(find.text('Verify Your Email'), findsOneWidget);
    expect(
      find.text('Please check your email for the verification link.'),
      findsOneWidget,
    );
    expect(find.text('Refresh'), findsOneWidget);
    expect(find.text('Resend Verification Email'), findsNothing);

    await tester.tap(find.text('Refresh'));
    await tester.pump();

    verify(() => authBloc.add(const RefreshCurrentUserEvent())).called(1);
  });

  testWidgets('does not update state after disposal', (tester) async {
    final completer = Completer<bool>();
    stubAuthState(const AuthUnauthenticated());
    when(
      () => authRepository.verifyEmailFromToken('token'),
    ).thenAnswer((_) => completer.future);

    await tester.pumpWidget(buildSubject(token: 'token'));
    await tester.pumpWidget(const SizedBox.shrink());

    completer.complete(false);
    await tester.pump();

    expect(tester.takeException(), isNull);
  });
}
