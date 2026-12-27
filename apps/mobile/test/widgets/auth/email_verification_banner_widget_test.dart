import 'dart:async';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/widgets/auth/email_verification_banner_widget.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockAuthRepository extends Mock implements AuthRepository {}

void main() {
  late MockAuthBloc authBloc;
  late MockAuthRepository authRepository;

  void stubAuthState(AuthState state) {
    when(() => authBloc.state).thenReturn(state);
    whenListen(authBloc, Stream<AuthState>.value(state), initialState: state);
  }

  Widget buildSubject({Size size = const Size(800, 600)}) {
    return RepositoryProvider<AuthRepository>.value(
      value: authRepository,
      child: BlocProvider<AuthBloc>.value(
        value: authBloc,
        child: MaterialApp(
          home: MediaQuery(
            data: MediaQueryData(size: size),
            child: const Scaffold(body: EmailVerificationBanner()),
          ),
        ),
      ),
    );
  }

  setUp(() {
    authBloc = MockAuthBloc();
    authRepository = MockAuthRepository();
  });

  testWidgets(
    'shows the banner for unverified users and resends verification email',
    (tester) async {
      final state = AuthAuthenticated(
        user: User(
          id: 'user-1',
          name: 'Test User',
          email: 'test@example.com',
          emailVerified: false,
        ),
      );

      stubAuthState(state);
      when(
        () => authRepository.resendVerificationEmail(),
      ).thenAnswer((_) async {});

      await tester.pumpWidget(buildSubject());

      expect(find.text('Email not verified'), findsOneWidget);
      expect(find.text('Send verification email'), findsOneWidget);

      await tester.tap(find.text('Send verification email'));
      await tester.pump();

      verify(() => authRepository.resendVerificationEmail()).called(1);
      expect(
        find.text('Verification email sent. Please check your inbox.'),
        findsOneWidget,
      );
    },
  );

  testWidgets('shows sending state while resend is in flight', (tester) async {
    final resendCompleter = Completer<void>();
    final state = AuthAuthenticated(
      user: User(
        id: 'user-1',
        name: 'Test User',
        email: 'test@example.com',
        emailVerified: false,
      ),
    );

    stubAuthState(state);
    when(
      () => authRepository.resendVerificationEmail(),
    ).thenAnswer((_) => resendCompleter.future);

    await tester.pumpWidget(buildSubject());

    await tester.tap(find.text('Send verification email'));
    await tester.pump();

    expect(find.text('Sending...'), findsOneWidget);
    expect(
      tester.widget<FilledButton>(find.byType(FilledButton)).onPressed,
      isNull,
    );

    resendCompleter.complete();
    await tester.pump();

    expect(
      find.text('Verification email sent. Please check your inbox.'),
      findsOneWidget,
    );
  });

  testWidgets('shows resend failures without the exception prefix', (
    tester,
  ) async {
    final state = AuthAuthenticated(
      user: User(
        id: 'user-1',
        name: 'Test User',
        email: 'test@example.com',
        emailVerified: false,
      ),
    );

    stubAuthState(state);
    when(
      () => authRepository.resendVerificationEmail(),
    ).thenThrow(Exception('Email service unavailable'));

    await tester.pumpWidget(buildSubject());

    await tester.tap(find.text('Send verification email'));
    await tester.pump();

    expect(find.text('Email service unavailable'), findsOneWidget);
  });

  testWidgets('uses compact layout on narrow screens', (tester) async {
    final state = AuthAuthenticated(
      user: User(
        id: 'user-1',
        name: 'Test User',
        email: 'test@example.com',
        emailVerified: false,
      ),
    );

    stubAuthState(state);

    await tester.pumpWidget(buildSubject(size: const Size(600, 800)));

    expect(find.text('Email not verified'), findsOneWidget);
    expect(find.text('Send verification email'), findsOneWidget);
    expect(
      tester
          .widget<SizedBox>(
            find
                .ancestor(
                  of: find.byType(FilledButton),
                  matching: find.byType(SizedBox),
                )
                .first,
          )
          .width,
      double.infinity,
    );
  });

  testWidgets('hides the banner when no verification is needed', (
    tester,
  ) async {
    stubAuthState(
      AuthAuthenticated(
        user: User(
          id: 'user-1',
          name: 'Test User',
          email: 'test@example.com',
          emailVerified: true,
        ),
      ),
    );

    await tester.pumpWidget(buildSubject());

    expect(find.text('Email not verified'), findsNothing);
    expect(find.text('Send verification email'), findsNothing);

    stubAuthState(
      AuthAuthenticated(
        user: User(id: 'user-1', name: 'Test User', emailVerified: false),
      ),
    );
    await tester.pumpWidget(buildSubject());

    expect(find.text('Email not verified'), findsNothing);

    stubAuthState(const AuthUnauthenticated());
    await tester.pumpWidget(buildSubject());

    expect(find.text('Email not verified'), findsNothing);
  });
}
