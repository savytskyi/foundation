import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/screens/auth/phone_verification_screen.dart';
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

  Widget buildSubject(AuthBloc authBloc, {bool isRegistration = true}) {
    final router = GoRouter(
      initialLocation: '/verify',
      routes: [
        GoRoute(
          path: '/verify',
          builder: (context, state) => PhoneVerificationScreen(
            phoneNumber: '+15551234567',
            name: 'Test User',
            isRegistration: isRegistration,
          ),
        ),
        GoRoute(
          path: '/auth/login',
          builder: (context, state) =>
              const Scaffold(body: Text('Login Route')),
        ),
      ],
    );

    return BlocProvider<AuthBloc>.value(
      value: authBloc,
      child: MaterialApp.router(routerConfig: router),
    );
  }

  Future<void> pressVerifyButton(WidgetTester tester) async {
    tester
        .widget<ElevatedButton>(find.byType(ElevatedButton))
        .onPressed
        ?.call();
    await tester.pump();
  }

  testWidgets('validates and submits registration verification codes', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());

    await tester.pumpWidget(buildSubject(authBloc));

    expect(find.text('Verify Your Phone'), findsOneWidget);
    expect(find.text('+15551234567'), findsOneWidget);

    await pressVerifyButton(tester);
    expect(find.text('Please enter the verification code'), findsOneWidget);
    verifyNever(() => authBloc.add(any()));

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Verification Code'),
      '123',
    );
    await pressVerifyButton(tester);
    expect(find.text('Enter 4 to 10 digits'), findsOneWidget);
    verifyNever(() => authBloc.add(any()));

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Verification Code'),
      '123456',
    );
    await pressVerifyButton(tester);

    verify(
      () => authBloc.add(
        const VerifyPhoneLoginEvent(
          phoneNumber: '+15551234567',
          verificationCode: '123456',
          name: 'Test User',
        ),
      ),
    ).called(1);

    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('submits login verification without registration name', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());

    await tester.pumpWidget(buildSubject(authBloc, isRegistration: false));
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Verification Code'),
      '5555',
    );
    await pressVerifyButton(tester);

    verify(
      () => authBloc.add(
        const VerifyPhoneLoginEvent(
          phoneNumber: '+15551234567',
          verificationCode: '5555',
        ),
      ),
    ).called(1);

    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('resends after countdown and navigates back to login', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, initialState: const AuthUnauthenticated());

    await tester.pumpWidget(buildSubject(authBloc));

    expect(find.text('Resend code in 60s'), findsOneWidget);
    expect(
      tester
          .widget<TextButton>(
            find.widgetWithText(TextButton, 'Resend code in 60s'),
          )
          .onPressed,
      isNull,
    );

    await tester.pump(const Duration(seconds: 60));
    await tester.pump();

    final resendButton = tester.widget<TextButton>(
      find.widgetWithText(TextButton, 'Resend verification code'),
    );
    resendButton.onPressed!();
    await tester.pump();

    verifyNever(() => authBloc.add(any()));
    expect(find.text('Human Verification'), findsOneWidget);

    await tester.tap(find.byTooltip('Close'));
    await tester.pumpAndSettle();
    final backButton = find.widgetWithText(OutlinedButton, 'Back to Login');
    await tester.ensureVisible(backButton);
    await tester.tap(backButton);
    await tester.pumpAndSettle();
    expect(find.text('Login Route'), findsOneWidget);

    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('renders loading and error states', (tester) async {
    final loadingBloc = MockAuthBloc();
    stubAuthBloc(loadingBloc, initialState: const AuthLoading());

    await tester.pumpWidget(buildSubject(loadingBloc));
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());

    final errorBloc = MockAuthBloc();
    stubAuthBloc(
      errorBloc,
      initialState: const AuthError(message: 'Invalid code'),
    );

    await tester.pumpWidget(buildSubject(errorBloc));
    expect(find.text('Invalid code'), findsOneWidget);
    await tester.pumpWidget(const SizedBox.shrink());
  });
}
