import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/screens/auth/login_home_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Widget buildSubject(AuthBloc authBloc) {
    final router = GoRouter(
      initialLocation: '/auth/home',
      routes: [
        GoRoute(
          path: '/auth/home',
          builder: (context, state) => const LoginHomeScreen(),
        ),
        GoRoute(
          path: '/auth/login',
          builder: (context, state) =>
              const Scaffold(body: Text('Login Route')),
        ),
        GoRoute(
          path: '/auth/signup',
          builder: (context, state) =>
              const Scaffold(body: Text('Signup Route')),
        ),
      ],
    );
    addTearDown(router.dispose);

    return BlocProvider<AuthBloc>.value(
      value: authBloc,
      child: MaterialApp.router(routerConfig: router),
    );
  }

  void stubAuthBloc(MockAuthBloc authBloc) {
    when(() => authBloc.state).thenReturn(const AuthUnauthenticated());
    whenListen(
      authBloc,
      const Stream<AuthState>.empty(),
      initialState: const AuthUnauthenticated(),
    );
  }

  testWidgets('email login button opens the login route', (tester) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc);

    await tester.pumpWidget(buildSubject(authBloc));

    await tester.tap(find.text('Login with Email or Phone Number'));
    await tester.pumpAndSettle();

    expect(find.text('Login Route'), findsOneWidget);
  });

  testWidgets('sign up button opens the signup route', (tester) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc);

    await tester.pumpWidget(buildSubject(authBloc));

    await tester.tap(find.text('Sign up'));
    await tester.pumpAndSettle();

    expect(find.text('Signup Route'), findsOneWidget);
  });
}
