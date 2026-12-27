import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/widgets/auth/email_verification/email_already_verified_widget.dart';
import 'package:flutter_app/widgets/auth/email_verification/email_verification_success_widget.dart';
import 'package:flutter_app/widgets/auth/state_widgets/auth_error_widget.dart';
import 'package:flutter_app/widgets/auth/state_widgets/password_reset_sent_widget.dart';
import 'package:flutter_app/widgets/auth/state_widgets/phone_code_sent_widget.dart';
import 'package:go_router/go_router.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

Widget _wrap(Widget child) {
  return MaterialApp(home: Scaffold(body: child));
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('AuthErrorWidget dispatches ClearErrorEvent when dismissed', (
    tester,
  ) async {
    final bloc = MockAuthBloc();
    when(() => bloc.state).thenReturn(const AuthInitial());

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: bloc,
          child: const Scaffold(
            body: AuthErrorWidget(message: 'Invalid credentials'),
          ),
        ),
      ),
    );

    expect(find.text('Invalid credentials'), findsOneWidget);

    await tester.tap(find.byIcon(Icons.close));
    await tester.pump();

    verify(() => bloc.add(const ClearErrorEvent())).called(1);
  });

  testWidgets('PasswordResetSentWidget shows destination email', (
    tester,
  ) async {
    await tester.pumpWidget(
      _wrap(const PasswordResetSentWidget(email: 'user@example.com')),
    );

    expect(find.text('Password reset email sent!'), findsOneWidget);
    expect(
      find.text(
        'Check your email at user@example.com for password reset instructions',
      ),
      findsOneWidget,
    );
  });

  testWidgets('PhoneCodeSentWidget shows destination phone number', (
    tester,
  ) async {
    await tester.pumpWidget(
      _wrap(const PhoneCodeSentWidget(phoneNumber: '+15551234567')),
    );

    expect(find.text('Verification code sent!'), findsOneWidget);
    expect(
      find.text(
        'Check your SMS for the verification code sent to +15551234567',
      ),
      findsOneWidget,
    );
  });

  testWidgets('EmailAlreadyVerifiedWidget continues to home route', (
    tester,
  ) async {
    final router = GoRouter(
      initialLocation: '/verified',
      routes: [
        GoRoute(
          path: '/verified',
          builder: (context, state) => const EmailAlreadyVerifiedWidget(),
        ),
        GoRoute(
          path: '/home',
          builder: (context, state) => const Scaffold(body: Text('Home Route')),
        ),
      ],
    );

    await tester.pumpWidget(MaterialApp.router(routerConfig: router));

    expect(find.text('Email Already Verified!'), findsOneWidget);
    expect(
      find.text('Your email address has already been verified.'),
      findsOneWidget,
    );

    await tester.tap(find.text('Continue to Home'));
    await tester.pumpAndSettle();

    expect(find.text('Home Route'), findsOneWidget);
  });

  testWidgets('EmailVerificationSuccessWidget continues to home route', (
    tester,
  ) async {
    final router = GoRouter(
      initialLocation: '/verified',
      routes: [
        GoRoute(
          path: '/verified',
          builder: (context, state) => const EmailVerificationSuccessWidget(),
        ),
        GoRoute(
          path: '/home',
          builder: (context, state) => const Scaffold(body: Text('Home Route')),
        ),
      ],
    );
    addTearDown(router.dispose);

    await tester.pumpWidget(MaterialApp.router(routerConfig: router));

    expect(find.text('Email Verified!'), findsOneWidget);
    expect(
      find.text('Your email has been successfully verified.'),
      findsOneWidget,
    );

    await tester.tap(find.text('Continue to Home'));
    await tester.pumpAndSettle();

    expect(find.text('Home Route'), findsOneWidget);
  });
}
