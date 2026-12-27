import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/action/action_bloc.dart';
import 'package:flutter_app/blocs/action/action_event.dart';
import 'package:flutter_app/blocs/action/action_state.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/screens/main/main_tab_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockActionBloc extends MockBloc<ActionEvent, ActionState>
    implements ActionBloc {}

void main() {
  final user = User(id: 'user-1', name: 'Test User');

  void stubAuthBloc(MockAuthBloc authBloc) {
    final state = AuthAuthenticated(user: user);
    when(() => authBloc.state).thenReturn(state);
    whenListen(authBloc, const Stream<AuthState>.empty(), initialState: state);
  }

  void stubActionBloc(MockActionBloc actionBloc, ActionState state) {
    when(() => actionBloc.state).thenReturn(state);
    whenListen(
      actionBloc,
      const Stream<ActionState>.empty(),
      initialState: state,
    );
  }

  Widget buildSubject({
    required AuthBloc authBloc,
    required ActionBloc actionBloc,
    int initialIndex = 0,
  }) {
    return MultiBlocProvider(
      providers: [
        BlocProvider<AuthBloc>.value(value: authBloc),
        BlocProvider<ActionBloc>.value(value: actionBloc),
      ],
      child: MaterialApp(home: MainTabScreen(initialIndex: initialIndex)),
    );
  }

  testWidgets('renders initial tab and switches bottom navigation pages', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final actionBloc = MockActionBloc();
    stubAuthBloc(authBloc);
    stubActionBloc(actionBloc, ActionInitial());

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, actionBloc: actionBloc),
    );

    expect(find.text('Home'), findsWidgets);
    expect(find.text('Welcome, Test User!'), findsOneWidget);

    await tester.tap(find.text('Actions'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Actions Screen'), findsOneWidget);

    await tester.tap(find.text('Settings'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Settings'), findsWidgets);
    expect(find.text('Account'), findsOneWidget);
  });

  testWidgets('honors non-zero initial index', (tester) async {
    final authBloc = MockAuthBloc();
    final actionBloc = MockActionBloc();
    stubAuthBloc(authBloc);
    stubActionBloc(actionBloc, ActionInitial());

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, actionBloc: actionBloc, initialIndex: 1),
    );

    expect(find.text('Actions Screen'), findsOneWidget);
  });
}
