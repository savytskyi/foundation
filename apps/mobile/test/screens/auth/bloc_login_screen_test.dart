import 'dart:async';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/screens/auth/bloc_login_screen.dart';
import 'package:flutter_app/widgets/auth/intl_phone_input.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mocktail/mocktail.dart';
import 'package:phone_form_field/phone_form_field.dart';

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

  Widget buildSubject(AuthBloc authBloc) {
    final router = GoRouter(
      initialLocation: '/auth/login',
      routes: [
        GoRoute(
          path: '/auth/login',
          builder: (context, state) => const BlocLoginScreen(),
        ),
        GoRoute(
          path: '/auth/forgot-password',
          builder: (context, state) =>
              const Scaffold(body: Text('Forgot Route')),
        ),
        GoRoute(
          path: '/auth/signup',
          builder: (context, state) =>
              const Scaffold(body: Text('Signup Route')),
        ),
        GoRoute(
          path: '/auth/verify-phone',
          builder: (context, state) => Scaffold(
            body: Text(
              'Verify ${state.uri.queryParameters['phone']} '
              '${state.uri.queryParameters['isRegistration']}',
            ),
          ),
        ),
      ],
    );

    return BlocProvider<AuthBloc>.value(
      value: authBloc,
      child: MaterialApp.router(routerConfig: router),
    );
  }

  Future<void> pressSignIn(WidgetTester tester) async {
    tester
        .widget<ElevatedButton>(find.widgetWithText(ElevatedButton, 'Sign In'))
        .onPressed
        ?.call();
    await tester.pump();
  }

  testWidgets('validates and dispatches email login with trimmed email', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());

    await tester.pumpWidget(buildSubject(authBloc));

    expect(find.text('Sign In'), findsWidgets);
    expect(find.widgetWithText(TextFormField, 'Email'), findsOneWidget);
    expect(find.widgetWithText(TextFormField, 'Password'), findsOneWidget);

    await pressSignIn(tester);
    expect(find.text('Please enter your email'), findsOneWidget);
    expect(find.text('Please enter a password'), findsOneWidget);
    verifyNever(() => authBloc.add(any()));

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Email'),
      'invalid',
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Password'),
      '123',
    );
    await pressSignIn(tester);
    expect(find.text('Please enter a valid email'), findsOneWidget);
    verifyNever(() => authBloc.add(any()));

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Email'),
      '  user@example.com  ',
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Password'),
      'secret123',
    );
    await pressSignIn(tester);

    verify(
      () => authBloc.add(
        const LoginEvent(email: 'user@example.com', password: 'secret123'),
      ),
    ).called(1);
  });

  testWidgets('blocks phone login without human verification', (tester) async {
    final authBloc = MockAuthBloc();
    final phoneNumber = PhoneNumber(isoCode: IsoCode.SI, nsn: '40123456');
    stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());

    await tester.pumpWidget(buildSubject(authBloc));

    await tester.tap(find.text('Phone'));
    await tester.pump();
    expect(find.byType(IntlPhoneInput), findsOneWidget);

    tester
        .state<PhoneFormFieldState>(find.byType(PhoneFormField))
        .didChange(phoneNumber);
    await tester.pump();
    await tester.pump();
    await pressSignIn(tester);

    expect(find.text('Human Verification'), findsOneWidget);
    verifyNever(() => authBloc.add(any()));
  });

  testWidgets('returns from phone to email login', (tester) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());

    await tester.pumpWidget(buildSubject(authBloc));

    await tester.tap(find.text('Phone'));
    await tester.pump();
    expect(find.byType(IntlPhoneInput), findsOneWidget);
    expect(find.widgetWithText(TextFormField, 'Email'), findsNothing);

    await tester.tap(find.text('Email'));
    await tester.pump();

    expect(find.byType(IntlPhoneInput), findsNothing);
    expect(find.widgetWithText(TextFormField, 'Email'), findsOneWidget);
  });

  testWidgets('renders auth state feedback widgets', (tester) async {
    final loadingBloc = MockAuthBloc();
    stubAuthBloc(loadingBloc, initialState: const AuthLoading());
    await tester.pumpWidget(buildSubject(loadingBloc));
    expect(find.byType(CircularProgressIndicator), findsWidgets);
    expect(find.widgetWithText(ElevatedButton, 'Sign In'), findsNothing);

    final errorBloc = MockAuthBloc();
    stubAuthBloc(
      errorBloc,
      initialState: const AuthError(message: 'Login failed'),
    );
    await tester.pumpWidget(buildSubject(errorBloc));
    expect(find.text('Login failed'), findsOneWidget);

    final resetBloc = MockAuthBloc();
    stubAuthBloc(
      resetBloc,
      initialState: const AuthPasswordResetSent(email: 'user@example.com'),
    );
    await tester.pumpWidget(buildSubject(resetBloc));
    expect(find.text('Password reset email sent!'), findsOneWidget);
    expect(
      find.text(
        'Check your email at user@example.com for password reset instructions',
      ),
      findsOneWidget,
    );

    final phoneBloc = MockAuthBloc();
    stubAuthBloc(
      phoneBloc,
      initialState: const AuthPhoneCodeSent(
        phoneNumber: '+15551234567',
        isRegistration: false,
      ),
    );
    await tester.pumpWidget(buildSubject(phoneBloc));
    expect(find.text('Verification code sent!'), findsOneWidget);
    expect(
      find.text(
        'Check your SMS for the verification code sent to +15551234567',
      ),
      findsOneWidget,
    );
  });

  testWidgets('navigates to auxiliary auth routes', (tester) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());

    await tester.pumpWidget(buildSubject(authBloc));

    tester
        .widget<TextButton>(find.widgetWithText(TextButton, 'Forgot Password?'))
        .onPressed!();
    await tester.pumpAndSettle();
    expect(find.text('Forgot Route'), findsOneWidget);

    await tester.pumpWidget(buildSubject(authBloc));
    tester
        .widget<TextButton>(find.widgetWithText(TextButton, 'Sign Up'))
        .onPressed!();
    await tester.pumpAndSettle();
    expect(find.text('Signup Route'), findsOneWidget);
  });

  testWidgets('pushes phone verification when the bloc sends a code', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final controller = StreamController<AuthState>();
    addTearDown(controller.close);

    stubAuthBloc(
      authBloc,
      initialState: const AuthUnauthenticated(),
      stream: controller.stream,
    );

    await tester.pumpWidget(buildSubject(authBloc));

    controller.add(
      const AuthPhoneCodeSent(
        phoneNumber: '+1 555 123 4567',
        isRegistration: false,
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.text('Verify +1 555 123 4567 false'), findsOneWidget);
  });
}
