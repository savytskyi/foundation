import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/screens/home/home_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

void main() {
  final user = User(id: 'user-1', name: 'Test User');

  void stubAuthBloc(MockAuthBloc authBloc, AuthState state) {
    when(() => authBloc.state).thenReturn(state);
    whenListen(authBloc, const Stream<AuthState>.empty(), initialState: state);
  }

  Widget buildSubject(AuthBloc authBloc, {bool withDrawerShell = false}) {
    final router = GoRouter(
      initialLocation: '/home',
      routes: [
        GoRoute(
          path: '/home',
          builder: (context, state) {
            const home = HomeScreen();
            if (!withDrawerShell) {
              return home;
            }
            return const Scaffold(
              drawer: Drawer(child: Text('Shell Drawer')),
              body: home,
            );
          },
        ),
        GoRoute(
          path: '/home/chat',
          builder: (context, state) => const Scaffold(body: Text('Chat Route')),
        ),
        GoRoute(
          path: '/home/subscriptions',
          builder: (context, state) =>
              const Scaffold(body: Text('Subscriptions Route')),
        ),
        GoRoute(
          path: '/home/store',
          builder: (context, state) =>
              const Scaffold(body: Text('Store Route')),
        ),
      ],
    );

    return BlocProvider<AuthBloc>.value(
      value: authBloc,
      child: MaterialApp.router(routerConfig: router),
    );
  }

  testWidgets('renders authenticated welcome and navigates menu cards', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));

    await tester.pumpWidget(buildSubject(authBloc));

    expect(find.text('Welcome, Test User!'), findsOneWidget);
    expect(find.text('Chat'), findsOneWidget);
    expect(find.text('Subscriptions'), findsOneWidget);
    expect(find.text('Store'), findsOneWidget);

    await tester.tap(find.text('Chat'));
    await tester.pumpAndSettle();
    expect(find.text('Chat Route'), findsOneWidget);

    final router = GoRouter.of(tester.element(find.text('Chat Route')));
    router.go('/home');
    await tester.pumpAndSettle();

    await tester.tap(find.text('Subscriptions'));
    await tester.pumpAndSettle();
    expect(find.text('Subscriptions Route'), findsOneWidget);

    router.go('/home');
    await tester.pumpAndSettle();

    await tester.tap(find.text('Store'));
    await tester.pumpAndSettle();
    expect(find.text('Store Route'), findsOneWidget);
  });

  testWidgets('falls back to generic welcome without authenticated user', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, const AuthUnauthenticated());

    await tester.pumpWidget(buildSubject(authBloc));

    expect(find.text('Welcome, User!'), findsOneWidget);
  });

  testWidgets('shows menu action on mobile widths', (tester) async {
    tester.view.physicalSize = const Size(390, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));

    await tester.pumpWidget(buildSubject(authBloc, withDrawerShell: true));

    expect(find.byIcon(Icons.menu), findsOneWidget);

    await tester.tap(find.byIcon(Icons.menu));
    await tester.pumpAndSettle();

    expect(find.text('Shell Drawer'), findsOneWidget);
  });
}
