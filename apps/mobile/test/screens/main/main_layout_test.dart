import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/screens/main/main_layout.dart';
import 'package:flutter_app/widgets/common/app_sidebar.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockAuthRepository extends Mock implements AuthRepository {}

void main() {
  final user = User(
    id: 'user-1',
    name: 'Test User',
    email: 'test@example.com',
    emailVerified: true,
  );

  void stubAuthBloc(MockAuthBloc authBloc) {
    final state = AuthAuthenticated(user: user);
    when(() => authBloc.state).thenReturn(state);
    whenListen(authBloc, const Stream<AuthState>.empty(), initialState: state);
  }

  Widget buildSubject({
    required AuthBloc authBloc,
    required AuthRepository authRepository,
    Future<void> Function()? applyWindowEffects,
  }) {
    final router = GoRouter(
      initialLocation: '/home',
      routes: [
        GoRoute(
          path: '/home',
          builder: (context, state) => MainLayout(
            applyWindowEffects: applyWindowEffects,
            child: const Text('Shell Child'),
          ),
        ),
        GoRoute(
          path: '/auth',
          builder: (context, state) => const Scaffold(body: Text('Auth Route')),
        ),
      ],
    );

    return RepositoryProvider<AuthRepository>.value(
      value: authRepository,
      child: BlocProvider<AuthBloc>.value(
        value: authBloc,
        child: MaterialApp.router(routerConfig: router),
      ),
    );
  }

  testWidgets('renders mobile shell with drawer sidebar', (tester) async {
    tester.view.physicalSize = const Size(500, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final authBloc = MockAuthBloc();
    final authRepository = MockAuthRepository();
    stubAuthBloc(authBloc);

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, authRepository: authRepository),
    );
    await tester.pump();

    expect(find.text('Shell Child'), findsOneWidget);
    expect(find.byType(AppSidebar), findsNothing);

    final scaffold = tester.widget<Scaffold>(find.byType(Scaffold));
    expect(scaffold.drawer, isA<AppSidebar>());
  });

  testWidgets('renders desktop shell with permanent collapsible sidebar', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1300, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final authBloc = MockAuthBloc();
    final authRepository = MockAuthRepository();
    stubAuthBloc(authBloc);

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, authRepository: authRepository),
    );
    await tester.pump();

    expect(find.text('Shell Child'), findsOneWidget);
    expect(find.byType(AppSidebar), findsOneWidget);

    await tester.tap(find.text('Collapse'));
    await tester.pump();
    expect(find.byIcon(Icons.menu), findsOneWidget);
  });

  testWidgets('keeps shell visible when applying window effects fails', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final authRepository = MockAuthRepository();
    stubAuthBloc(authBloc);
    var attempts = 0;

    await tester.pumpWidget(
      buildSubject(
        authBloc: authBloc,
        authRepository: authRepository,
        applyWindowEffects: () async {
          attempts += 1;
          throw StateError('window effects unavailable');
        },
      ),
    );
    await tester.pump();

    expect(attempts, 1);
    expect(find.text('Shell Child'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
