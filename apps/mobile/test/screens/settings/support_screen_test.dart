import 'dart:async';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/support/support_bloc.dart';
import 'package:flutter_app/blocs/support/support_event.dart';
import 'package:flutter_app/blocs/support/support_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/screens/settings/support_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockSupportBloc extends MockBloc<SupportEvent, SupportState>
    implements SupportBloc {}

class FakeAuthEvent extends Fake implements AuthEvent {}

class FakeSupportEvent extends Fake implements SupportEvent {}

void main() {
  final user = User(id: 'user-1', name: 'Test User', email: 'test@example.com');

  setUpAll(() {
    registerFallbackValue(FakeAuthEvent());
    registerFallbackValue(FakeSupportEvent());
  });

  void stubAuthBloc(MockAuthBloc authBloc, AuthState state) {
    when(() => authBloc.state).thenReturn(state);
    whenListen(authBloc, const Stream<AuthState>.empty(), initialState: state);
  }

  void stubSupportBloc(
    MockSupportBloc supportBloc, {
    SupportState? initialState,
    Stream<SupportState> stream = const Stream<SupportState>.empty(),
  }) {
    final resolvedInitialState = initialState ?? SupportInitial();
    when(() => supportBloc.state).thenReturn(resolvedInitialState);
    whenListen(supportBloc, stream, initialState: resolvedInitialState);
  }

  Widget buildSubject({
    required AuthBloc authBloc,
    required SupportBloc supportBloc,
    bool isBugReport = false,
  }) {
    return MultiBlocProvider(
      providers: [
        BlocProvider<AuthBloc>.value(value: authBloc),
        BlocProvider<SupportBloc>.value(value: supportBloc),
      ],
      child: MaterialApp(home: SupportScreen(isBugReport: isBugReport)),
    );
  }

  Future<void> pressSubmitButton(WidgetTester tester) async {
    final button = tester.widget<ElevatedButton>(find.byType(ElevatedButton));
    button.onPressed?.call();
    await tester.pump();
  }

  testWidgets('renders support form and prefills authenticated email', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final supportBloc = MockSupportBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubSupportBloc(supportBloc);

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, supportBloc: supportBloc),
    );

    expect(find.text('Contact Support'), findsOneWidget);
    expect(find.text('Need help? We\'re here to assist you.'), findsOneWidget);
    expect(find.widgetWithText(TextFormField, 'Subject'), findsOneWidget);
    expect(
      find.widgetWithText(TextFormField, 'Email (for response)'),
      findsOneWidget,
    );
    expect(
      find.widgetWithText(TextFormField, 'How can we help you?'),
      findsOneWidget,
    );
    expect(find.text('test@example.com'), findsOneWidget);
    expect(find.text('Support Tips:'), findsOneWidget);
  });

  testWidgets('renders bug report copy and tips', (tester) async {
    final authBloc = MockAuthBloc();
    final supportBloc = MockSupportBloc();
    stubAuthBloc(authBloc, const AuthInitial());
    stubSupportBloc(supportBloc);

    await tester.pumpWidget(
      buildSubject(
        authBloc: authBloc,
        supportBloc: supportBloc,
        isBugReport: true,
      ),
    );

    expect(find.text('Report a Bug'), findsOneWidget);
    expect(
      find.text('Found a bug? Let us know so we can fix it!'),
      findsOneWidget,
    );
    expect(find.widgetWithText(TextFormField, 'Bug Title'), findsOneWidget);
    expect(find.text('Bug Report Tips:'), findsOneWidget);
    expect(find.text('• Include steps to reproduce the bug'), findsOneWidget);
  });

  testWidgets('validates title email and description before submission', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final supportBloc = MockSupportBloc();
    stubAuthBloc(authBloc, const AuthInitial());
    stubSupportBloc(supportBloc);

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, supportBloc: supportBloc),
    );

    await pressSubmitButton(tester);

    expect(find.text('Please enter a title'), findsOneWidget);
    expect(find.text('Use between 10 and 5,000 characters'), findsOneWidget);
    verifyNever(() => supportBloc.add(any()));

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Subject'),
      '   ',
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Email (for response)'),
      'not-email',
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'How can we help you?'),
      'short',
    );
    await pressSubmitButton(tester);

    expect(find.text('Please enter a title'), findsOneWidget);
    expect(find.text('Please enter a valid email'), findsOneWidget);
    expect(find.text('Use between 10 and 5,000 characters'), findsOneWidget);
    verifyNever(() => supportBloc.add(any()));
  });

  testWidgets('submits a valid support request with optional email', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final supportBloc = MockSupportBloc();
    stubAuthBloc(authBloc, const AuthInitial());
    stubSupportBloc(supportBloc);

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, supportBloc: supportBloc),
    );

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Subject'),
      'Billing question',
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'How can we help you?'),
      'Please help me understand my latest invoice.',
    );

    await pressSubmitButton(tester);

    verify(
      () => supportBloc.add(
        const SubmitSupportRequestEvent(
          title: 'Billing question',
          email: null,
          description: 'Please help me understand my latest invoice.',
          isBugReport: false,
        ),
      ),
    ).called(1);
  });

  testWidgets('disables submit button while submitting', (tester) async {
    final authBloc = MockAuthBloc();
    final supportBloc = MockSupportBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubSupportBloc(supportBloc, initialState: SupportSubmitting());

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, supportBloc: supportBloc),
    );

    final button = tester.widget<ElevatedButton>(find.byType(ElevatedButton));
    expect(button.onPressed, isNull);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
  });

  testWidgets('shows feedback for error and success states', (tester) async {
    final authBloc = MockAuthBloc();
    final supportBloc = MockSupportBloc();
    final controller = StreamController<SupportState>();
    addTearDown(controller.close);

    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubSupportBloc(supportBloc, stream: controller.stream);

    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => MultiBlocProvider(
            providers: [
              BlocProvider<AuthBloc>.value(value: authBloc),
              BlocProvider<SupportBloc>.value(value: supportBloc),
            ],
            child: const SupportScreen(isBugReport: false),
          ),
        ),
      ),
    );

    controller.add(const SupportError('Unable to submit'));
    await tester.pump();
    expect(find.text('Unable to submit'), findsOneWidget);

    controller.add(const SupportSubmitted('Request received'));
    await tester.pump();
    expect(tester.takeException(), isNull);
  });
}
