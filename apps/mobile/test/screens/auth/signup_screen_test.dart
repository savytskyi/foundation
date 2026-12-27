import 'dart:async';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/screens/auth/signup_screen.dart';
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
      initialLocation: '/signup',
      routes: [
        GoRoute(
          path: '/signup',
          builder: (context, state) => const SignupScreen(),
        ),
        GoRoute(
          path: '/auth/login',
          builder: (context, state) =>
              const Scaffold(body: Text('Login Route')),
        ),
        GoRoute(
          path: '/auth/verify-phone',
          builder: (context, state) =>
              const Scaffold(body: Text('Verify Phone Route')),
        ),
      ],
    );

    return BlocProvider<AuthBloc>.value(
      value: authBloc,
      child: MaterialApp.router(routerConfig: router),
    );
  }

  Future<void> pressSignUp(WidgetTester tester) async {
    tester
        .widget<ElevatedButton>(find.widgetWithText(ElevatedButton, 'Sign Up'))
        .onPressed
        ?.call();
    await tester.pump();
  }

  Finder termsText() {
    return find.textContaining(
      'I agree to the Terms of Service and Privacy Policy',
      findRichText: true,
    );
  }

  Future<void> agreeToTermsByText(WidgetTester tester) async {
    await tester.ensureVisible(termsText());
    await tester.tap(termsText());
    await tester.pump();
  }

  testWidgets('validates email sign up and dispatches register event', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());

    await tester.pumpWidget(buildSubject(authBloc));

    expect(find.text('Sign Up'), findsWidgets);
    expect(find.widgetWithText(TextFormField, 'Full Name'), findsOneWidget);
    expect(find.widgetWithText(TextFormField, 'Email'), findsOneWidget);
    expect(find.widgetWithText(TextFormField, 'Password'), findsOneWidget);

    await pressSignUp(tester);
    expect(
      find.text('Please accept the Terms of Service and Privacy Policy'),
      findsOneWidget,
    );
    verifyNever(() => authBloc.add(any()));

    tester.widget<Checkbox>(find.byType(Checkbox)).onChanged!(true);
    await tester.pump();
    await pressSignUp(tester);

    expect(find.text('Please enter your full name'), findsOneWidget);
    expect(find.text('Please enter your email'), findsOneWidget);
    expect(find.text('Please enter a password'), findsOneWidget);
    expect(find.text('Please confirm your password'), findsOneWidget);
    verifyNever(() => authBloc.add(any()));

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Full Name'),
      'Test User',
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Email'),
      'test@example.com',
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Password'),
      'secret123',
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Confirm Password'),
      'different',
    );
    await pressSignUp(tester);
    expect(find.text('Passwords do not match'), findsOneWidget);
    verifyNever(() => authBloc.add(any()));

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Confirm Password'),
      'secret123',
    );
    await pressSignUp(tester);

    verify(
      () => authBloc.add(
        const RegisterEvent(
          name: 'Test User',
          email: 'test@example.com',
          password: 'secret123',
        ),
      ),
    ).called(1);
  });

  testWidgets('renders phone method and navigates from sign-in prompt', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());

    await tester.pumpWidget(buildSubject(authBloc));

    await tester.tap(find.text('Phone'));
    await tester.pump();
    expect(find.byType(IntlPhoneInput), findsOneWidget);
    expect(find.text('Phone Number'), findsOneWidget);

    await tester.tap(find.text('Email'));
    await tester.pump();
    expect(find.widgetWithText(TextFormField, 'Email'), findsOneWidget);

    tester
        .widget<TextButton>(find.widgetWithText(TextButton, 'Sign In'))
        .onPressed!();
    await tester.pumpAndSettle();
    expect(find.text('Login Route'), findsOneWidget);
  });

  testWidgets('phone sign up validates the phone field before dispatching', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());

    await tester.pumpWidget(buildSubject(authBloc));

    await tester.tap(find.text('Phone'));
    await tester.pump();
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Full Name'),
      'Phone User',
    );
    await agreeToTermsByText(tester);
    await pressSignUp(tester);

    expect(find.text('You must enter a value'), findsOneWidget);
    verifyNever(() => authBloc.add(any()));
  });

  testWidgets('blocks phone sign up without human verification', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());

    await tester.pumpWidget(buildSubject(authBloc));

    await tester.tap(find.text('Phone'));
    await tester.pump();
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Full Name'),
      'Phone User',
    );

    final phoneField = tester.widget<PhoneFormField>(
      find.byType(PhoneFormField),
    );
    phoneField.controller!.value = PhoneNumber.parse('+14155552671');
    await tester.pump();
    await tester.pump();

    await agreeToTermsByText(tester);
    await pressSignUp(tester);

    expect(find.text('Human Verification'), findsOneWidget);
    verifyNever(() => authBloc.add(any()));
  });

  testWidgets('renders loading error and phone-code states', (tester) async {
    final loadingBloc = MockAuthBloc();
    stubAuthBloc(loadingBloc, initialState: const AuthLoading());

    await tester.pumpWidget(buildSubject(loadingBloc));
    expect(find.byType(CircularProgressIndicator), findsWidgets);

    final errorBloc = MockAuthBloc();
    stubAuthBloc(
      errorBloc,
      initialState: const AuthError(message: 'Registration failed'),
    );
    await tester.pumpWidget(buildSubject(errorBloc));
    expect(find.text('Registration failed'), findsOneWidget);

    final phoneBloc = MockAuthBloc();
    stubAuthBloc(
      phoneBloc,
      initialState: const AuthPhoneCodeSent(
        phoneNumber: '+15551234567',
        name: 'Test User',
        isRegistration: true,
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

  testWidgets('pushes phone verification when phone code is sent', (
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
        phoneNumber: '+15551234567',
        name: 'Test User',
        isRegistration: true,
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.text('Verify Phone Route'), findsOneWidget);
  });

  testWidgets('IntlPhoneInput reports initial value and updates decoration', (
    tester,
  ) async {
    PhoneNumber? changedPhone;
    bool? isValid;
    final focusNode = FocusNode();
    addTearDown(focusNode.dispose);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: IntlPhoneInput(
            focusNode: focusNode,
            initialValue: PhoneNumber(isoCode: IsoCode.US, nsn: '5551234567'),
            errorMessage: 'Invalid phone',
            isRequired: true,
            onInputChanged: (phone) => changedPhone = phone,
            onInputValidated: (valid) => isValid = valid,
          ),
        ),
      ),
    );
    await tester.pump();

    expect(find.text('Phone Number'), findsOneWidget);
    expect(find.text('Invalid phone'), findsOneWidget);
    expect(changedPhone?.nsn, '5551234567');
    expect(isValid, isA<bool>());

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: IntlPhoneInput(
            initialValue: PhoneNumber(isoCode: IsoCode.GB, nsn: ''),
            onInputChanged: (phone) => changedPhone = phone,
            onInputValidated: (valid) => isValid = valid,
          ),
        ),
      ),
    );
    await tester.pump();

    expect(find.text('Phone Number'), findsOneWidget);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: IntlPhoneInput(
            onInputChanged: (phone) => changedPhone = phone,
            onInputValidated: (valid) => isValid = valid,
          ),
        ),
      ),
    );
    await tester.pump();

    expect(find.text('Phone Number'), findsOneWidget);
  });
}
