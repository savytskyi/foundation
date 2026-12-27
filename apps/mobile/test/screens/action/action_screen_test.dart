import 'dart:async';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/action/action_bloc.dart';
import 'package:flutter_app/blocs/action/action_event.dart';
import 'package:flutter_app/blocs/action/action_state.dart';
import 'package:flutter_app/screens/action/action_screen.dart';
import 'package:flutter_app/screens/ui/ui_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';

class MockActionBloc extends MockBloc<ActionEvent, ActionState>
    implements ActionBloc {}

class FakeActionEvent extends Fake implements ActionEvent {}

void main() {
  setUpAll(() {
    registerFallbackValue(FakeActionEvent());
  });

  void stubActionBloc(
    MockActionBloc actionBloc, {
    required ActionState initialState,
    Stream<ActionState> stream = const Stream<ActionState>.empty(),
  }) {
    when(() => actionBloc.state).thenReturn(initialState);
    whenListen(actionBloc, stream, initialState: initialState);
  }

  Widget buildSubject(ActionBloc actionBloc) {
    return BlocProvider<ActionBloc>.value(
      value: actionBloc,
      child: const MaterialApp(home: ActionScreen()),
    );
  }

  Widget buildDrawerSubject(ActionBloc actionBloc) {
    return BlocProvider<ActionBloc>.value(
      value: actionBloc,
      child: const MaterialApp(
        home: Scaffold(
          drawer: Drawer(child: Text('Actions Drawer')),
          body: ActionScreen(),
        ),
      ),
    );
  }

  testWidgets('renders debug tools and dispatches test notification event', (
    tester,
  ) async {
    final actionBloc = MockActionBloc();
    stubActionBloc(actionBloc, initialState: ActionInitial());

    await tester.pumpWidget(buildSubject(actionBloc));

    expect(find.text('Actions Screen'), findsOneWidget);
    expect(find.text('Debug Tools'), findsOneWidget);

    await tester.tap(find.text('Test Push Notification (5s delay)'));
    await tester.pump();

    verify(
      () => actionBloc.add(
        const TestPushNotificationEvent(
          title: 'Test Push Notification',
          body: 'This notification will navigate to the Actions screen!',
          route: '/actions',
        ),
      ),
    ).called(1);
  });

  testWidgets('shows loading and opens UI catalog', (tester) async {
    final actionBloc = MockActionBloc();
    stubActionBloc(actionBloc, initialState: ActionLoading());

    await tester.pumpWidget(buildSubject(actionBloc));

    expect(find.text('Sending...'), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);

    await tester.tap(find.text('UI Elements Test'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.byType(UIScreen), findsOneWidget);
    expect(find.text('UI Elements'), findsOneWidget);
  });

  testWidgets('opens the shell drawer from the mobile menu button', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(500, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final actionBloc = MockActionBloc();
    stubActionBloc(actionBloc, initialState: ActionInitial());

    await tester.pumpWidget(buildDrawerSubject(actionBloc));

    await tester.tap(find.byIcon(Icons.menu));
    await tester.pumpAndSettle();

    expect(find.text('Actions Drawer'), findsOneWidget);
  });

  testWidgets('shows success and error feedback from bloc states', (
    tester,
  ) async {
    final actionBloc = MockActionBloc();
    final controller = StreamController<ActionState>();
    addTearDown(controller.close);

    stubActionBloc(
      actionBloc,
      initialState: ActionInitial(),
      stream: controller.stream,
    );

    await tester.pumpWidget(buildSubject(actionBloc));

    controller.add(const ActionSuccess('Notification scheduled'));
    await tester.pump();
    expect(find.text('Notification scheduled'), findsOneWidget);

    controller.add(const ActionError('Notification failed'));
    await tester.pump();
    expect(tester.takeException(), isNull);
  });
}
