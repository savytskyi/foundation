import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/screens/auth/forgot_password_screen.dart';
import 'package:flutter_app/screens/auth/reset_password_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class FakeAuthEvent extends Fake implements AuthEvent {}

void main() {
  setUpAll(() {
    registerFallbackValue(FakeAuthEvent());
  });

  void stubAuthBloc(
    MockAuthBloc authBloc, {
    required AuthState initialState,
    Stream<AuthState> stream = const Stream<AuthState>.empty(),
  }) {
    when(() => authBloc.state).thenReturn(initialState);
    whenListen(authBloc, stream, initialState: initialState);
  }

  Widget buildForgotPassword(AuthBloc authBloc) {
    return BlocProvider<AuthBloc>.value(
      value: authBloc,
      child: const MaterialApp(home: ForgotPasswordScreen()),
    );
  }

  Widget buildResetPassword(
    AuthBloc authBloc, {
    String uid = 'uid-1',
    String token = 'token-1',
  }) {
    return BlocProvider<AuthBloc>.value(
      value: authBloc,
      child: MaterialApp(
        home: ResetPasswordScreen(uid: uid, token: token),
      ),
    );
  }

  Future<void> pressElevatedButton(WidgetTester tester) async {
    tester
        .widget<ElevatedButton>(find.byType(ElevatedButton))
        .onPressed
        ?.call();
    await tester.pump();
  }

  group('ForgotPasswordScreen', () {
    testWidgets('validates email and dispatches reset request', (tester) async {
      final authBloc = MockAuthBloc();
      stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());

      await tester.pumpWidget(buildForgotPassword(authBloc));

      expect(find.text('Forgot Password?'), findsOneWidget);
      await pressElevatedButton(tester);
      expect(find.text('Please enter your email'), findsOneWidget);
      verifyNever(() => authBloc.add(any()));

      await tester.enterText(
        find.widgetWithText(TextFormField, 'Email'),
        'not-email',
      );
      await pressElevatedButton(tester);
      expect(find.text('Please enter a valid email'), findsOneWidget);
      verifyNever(() => authBloc.add(any()));

      await tester.enterText(
        find.widgetWithText(TextFormField, 'Email'),
        'reset@example.com',
      );
      await pressElevatedButton(tester);

      verify(
        () =>
            authBloc.add(const ForgotPasswordEvent(email: 'reset@example.com')),
      ).called(1);
    });

    testWidgets('renders loading error and sent states', (tester) async {
      final authBloc = MockAuthBloc();
      stubAuthBloc(authBloc, initialState: const AuthLoading());

      await tester.pumpWidget(buildForgotPassword(authBloc));
      expect(find.byType(CircularProgressIndicator), findsOneWidget);

      final errorBloc = MockAuthBloc();
      stubAuthBloc(
        errorBloc,
        initialState: const AuthError(message: 'Reset failed'),
      );
      await tester.pumpWidget(buildForgotPassword(errorBloc));
      expect(find.text('Reset failed'), findsOneWidget);

      final sentBloc = MockAuthBloc();
      stubAuthBloc(
        sentBloc,
        initialState: const AuthPasswordResetSent(email: 'reset@example.com'),
      );
      await tester.pumpWidget(buildForgotPassword(sentBloc));
      expect(find.text('Password reset email sent!'), findsOneWidget);
      expect(
        find.text(
          'Check your email at reset@example.com for password reset instructions',
        ),
        findsOneWidget,
      );
      expect(
        find.widgetWithText(OutlinedButton, 'Back to Login'),
        findsWidgets,
      );
    });

    testWidgets('back to login button navigates to login route', (
      tester,
    ) async {
      final authBloc = MockAuthBloc();
      stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());
      final router = GoRouter(
        routes: [
          GoRoute(
            path: '/',
            builder: (context, state) => const ForgotPasswordScreen(),
          ),
          GoRoute(
            path: '/auth/login',
            builder: (context, state) => const Scaffold(body: Text('Login')),
          ),
        ],
      );
      addTearDown(router.dispose);

      await tester.pumpWidget(
        BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: MaterialApp.router(routerConfig: router),
        ),
      );

      await tester.tap(find.widgetWithText(OutlinedButton, 'Back to Login'));
      await tester.pumpAndSettle();

      expect(find.text('Login'), findsOneWidget);
    });
  });

  group('ResetPasswordScreen', () {
    testWidgets('validates password fields and dispatches confirmation', (
      tester,
    ) async {
      final authBloc = MockAuthBloc();
      stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());

      await tester.pumpWidget(buildResetPassword(authBloc));

      expect(find.text('Choose a New Password'), findsOneWidget);
      await pressElevatedButton(tester);
      expect(find.text('Please enter a password'), findsNWidgets(2));
      verifyNever(() => authBloc.add(any()));

      await tester.enterText(
        find.widgetWithText(TextFormField, 'New Password'),
        '1234567',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, 'Confirm Password'),
        '12345678',
      );
      await pressElevatedButton(tester);
      expect(
        find.text('Password must be at least 8 characters'),
        findsOneWidget,
      );
      expect(find.text('Passwords do not match'), findsOneWidget);
      verifyNever(() => authBloc.add(any()));

      await tester.enterText(
        find.widgetWithText(TextFormField, 'New Password'),
        'strong-password',
      );
      await tester.enterText(
        find.widgetWithText(TextFormField, 'Confirm Password'),
        'strong-password',
      );
      await pressElevatedButton(tester);

      verify(
        () => authBloc.add(
          const ConfirmPasswordResetEvent(
            uid: 'uid-1',
            token: 'token-1',
            newPassword: 'strong-password',
          ),
        ),
      ).called(1);
    });

    testWidgets('handles invalid link and bloc states', (tester) async {
      final authBloc = MockAuthBloc();
      stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());

      await tester.pumpWidget(buildResetPassword(authBloc, uid: '', token: ''));
      expect(
        find.text('This password reset link is invalid or incomplete.'),
        findsOneWidget,
      );
      expect(
        tester.widget<ElevatedButton>(find.byType(ElevatedButton)).onPressed,
        isNull,
      );

      final loadingBloc = MockAuthBloc();
      stubAuthBloc(loadingBloc, initialState: const AuthLoading());
      await tester.pumpWidget(buildResetPassword(loadingBloc));
      expect(find.byType(CircularProgressIndicator), findsOneWidget);

      final errorBloc = MockAuthBloc();
      stubAuthBloc(
        errorBloc,
        initialState: const AuthError(message: 'Reset failed'),
      );
      await tester.pumpWidget(buildResetPassword(errorBloc));
      expect(find.text('Reset failed'), findsOneWidget);

      final completeBloc = MockAuthBloc();
      stubAuthBloc(
        completeBloc,
        initialState: const AuthPasswordResetComplete(),
      );
      await tester.pumpWidget(buildResetPassword(completeBloc));
      expect(
        find.text(
          'Your password has been reset. You can now sign in with the new password.',
        ),
        findsOneWidget,
      );
      expect(find.widgetWithText(TextFormField, 'New Password'), findsNothing);
    });

    testWidgets('back to login button navigates to login route', (
      tester,
    ) async {
      final authBloc = MockAuthBloc();
      stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());
      final router = GoRouter(
        routes: [
          GoRoute(
            path: '/',
            builder: (context, state) =>
                const ResetPasswordScreen(uid: 'uid-1', token: 'token-1'),
          ),
          GoRoute(
            path: '/auth/login',
            builder: (context, state) => const Scaffold(body: Text('Login')),
          ),
        ],
      );
      addTearDown(router.dispose);

      await tester.pumpWidget(
        BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: MaterialApp.router(routerConfig: router),
        ),
      );

      await tester.tap(find.widgetWithText(OutlinedButton, 'Back to Login'));
      await tester.pumpAndSettle();

      expect(find.text('Login'), findsOneWidget);
    });
  });
}
