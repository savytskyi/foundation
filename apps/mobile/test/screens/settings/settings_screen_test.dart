import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/screens/settings/settings_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class FakeAuthEvent extends Fake implements AuthEvent {}

void main() {
  const settingsPath = '/home/settings';

  final user = User(
    id: 'user-1',
    name: 'Test User',
    email: 'test@example.com',
    phoneNumber: '+15551234567',
  );

  setUpAll(() {
    registerFallbackValue(FakeAuthEvent());
  });

  void stubAuthBloc(MockAuthBloc authBloc, AuthState state) {
    when(() => authBloc.state).thenReturn(state);
    whenListen(authBloc, const Stream<AuthState>.empty(), initialState: state);
  }

  Widget buildSubject(AuthBloc authBloc) {
    final router = GoRouter(
      initialLocation: settingsPath,
      routes: [
        GoRoute(
          path: settingsPath,
          builder: (context, state) => const SettingsScreen(),
        ),
        GoRoute(
          path: '/home/profile',
          builder: (context, state) =>
              const Scaffold(body: Text('Profile Route')),
        ),
        GoRoute(
          path: '/home/settings/faq',
          builder: (context, state) => const Scaffold(body: Text('FAQ Route')),
        ),
        GoRoute(
          path: '/home/settings/support',
          builder: (context, state) =>
              const Scaffold(body: Text('Support Route')),
        ),
        GoRoute(
          path: '/home/settings/bug-report',
          builder: (context, state) =>
              const Scaffold(body: Text('Bug Report Route')),
        ),
        GoRoute(
          path: '/home/settings/legal-pp',
          builder: (context, state) =>
              const Scaffold(body: Text('Privacy Route')),
        ),
        GoRoute(
          path: '/home/settings/legal-tos',
          builder: (context, state) =>
              const Scaffold(body: Text('Terms Route')),
        ),
        GoRoute(
          path: '/home/settings/delete-account',
          builder: (context, state) =>
              const Scaffold(body: Text('Delete Account Route')),
        ),
        GoRoute(
          path: '/auth',
          builder: (context, state) => const Scaffold(body: Text('Auth Route')),
        ),
      ],
    );

    return BlocProvider<AuthBloc>.value(
      value: authBloc,
      child: MaterialApp.router(routerConfig: router),
    );
  }

  testWidgets('renders authenticated user profile and settings sections', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));

    await tester.pumpWidget(buildSubject(authBloc));

    expect(find.text('Settings'), findsOneWidget);
    expect(find.text('Test User'), findsOneWidget);
    expect(find.text('test@example.com'), findsOneWidget);
    expect(find.text('Account'), findsOneWidget);
    expect(find.text('Support'), findsOneWidget);
    expect(find.text('Profile'), findsOneWidget);

    await tester.scrollUntilVisible(find.text('Legal'), 200);
    expect(find.text('Legal'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Actions'), 200);
    expect(find.text('Actions'), findsOneWidget);
    expect(find.text('Delete Account'), findsOneWidget);
  });

  testWidgets('omits profile header when no user is authenticated', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, const AuthInitial());

    await tester.pumpWidget(buildSubject(authBloc));

    expect(find.text('Test User'), findsNothing);
    expect(find.text('Profile'), findsOneWidget);
  });

  testWidgets('navigates from key settings tiles', (tester) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));

    await tester.pumpWidget(buildSubject(authBloc));

    await tester.tap(find.widgetWithText(ListTile, 'FAQs'));
    await tester.pumpAndSettle();
    expect(find.text('FAQ Route'), findsOneWidget);

    final router = GoRouter.of(tester.element(find.text('FAQ Route')));
    router.go(settingsPath);
    await tester.pumpAndSettle();

    await tester.tap(find.widgetWithText(ListTile, 'Contact Support'));
    await tester.pumpAndSettle();
    expect(find.text('Support Route'), findsOneWidget);

    router.go(settingsPath);
    await tester.pumpAndSettle();

    await tester.scrollUntilVisible(
      find.widgetWithText(ListTile, 'Privacy Policy'),
      200,
    );
    await tester.tap(find.widgetWithText(ListTile, 'Privacy Policy'));
    await tester.pumpAndSettle();
    expect(find.text('Privacy Route'), findsOneWidget);
  });

  testWidgets('navigates from remaining settings tiles', (tester) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));

    await tester.pumpWidget(buildSubject(authBloc));

    await tester.tap(find.widgetWithText(ListTile, 'Profile'));
    await tester.pumpAndSettle();
    expect(find.text('Profile Route'), findsOneWidget);

    final router = GoRouter.of(tester.element(find.text('Profile Route')));
    router.go(settingsPath);
    await tester.pumpAndSettle();

    await tester.tap(find.widgetWithText(ListTile, 'Privacy & Security'));
    await tester.pumpAndSettle();
    expect(find.text('Privacy Route'), findsOneWidget);

    router.go(settingsPath);
    await tester.pumpAndSettle();

    await tester.scrollUntilVisible(
      find.widgetWithText(ListTile, 'Report a Bug'),
      200,
    );
    await tester.drag(find.byType(ListView), const Offset(0, -120));
    await tester.pump();
    await tester.tap(find.widgetWithText(ListTile, 'Report a Bug'));
    await tester.pumpAndSettle();
    expect(find.text('Bug Report Route'), findsOneWidget);

    router.go(settingsPath);
    await tester.pumpAndSettle();

    await tester.scrollUntilVisible(
      find.widgetWithText(ListTile, 'Terms of Service'),
      200,
    );
    await tester.drag(find.byType(ListView), const Offset(0, -120));
    await tester.pump();
    await tester.tap(find.widgetWithText(ListTile, 'Terms of Service'));
    await tester.pumpAndSettle();
    expect(find.text('Terms Route'), findsOneWidget);
  });

  testWidgets('shows phone-only profile header with photo', (tester) async {
    final authBloc = MockAuthBloc();
    final originalOnError = FlutterError.onError;
    FlutterError.onError = (details) {
      if (details.exception is NetworkImageLoadException) {
        return;
      }
      originalOnError?.call(details);
    };
    addTearDown(() => FlutterError.onError = originalOnError);

    final photoUser = User(
      id: 'user-2',
      name: 'Photo User',
      phoneNumber: '+15559876543',
      profilePhotoUrl: 'https://example.com/avatar.png',
    );
    stubAuthBloc(authBloc, AuthAuthenticated(user: photoUser));

    await tester.pumpWidget(buildSubject(authBloc));

    expect(find.text('Photo User'), findsOneWidget);
    expect(find.text('+15559876543'), findsOneWidget);
    expect(find.text('test@example.com'), findsNothing);

    final avatar = tester.widget<CircleAvatar>(find.byType(CircleAvatar));
    final image = avatar.backgroundImage as NetworkImage?;
    expect(image?.url, 'https://example.com/avatar.png');
    expect(avatar.child, isNull);

    await tester.tap(find.text('Photo User'));
    await tester.pumpAndSettle();
    expect(find.text('Profile Route'), findsOneWidget);
  });

  testWidgets('opens delete account route from actions section', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));

    await tester.pumpWidget(buildSubject(authBloc));

    await tester.scrollUntilVisible(
      find.widgetWithText(ListTile, 'Delete Account'),
      200,
    );
    await tester.drag(find.byType(ListView), const Offset(0, -120));
    await tester.pump();
    await tester.tap(find.widgetWithText(ListTile, 'Delete Account'));
    await tester.pumpAndSettle();

    expect(find.text('Delete Account Route'), findsOneWidget);
  });

  testWidgets('cancels and confirms logout dialog', (tester) async {
    final authBloc = MockAuthBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));

    await tester.pumpWidget(buildSubject(authBloc));

    await tester.scrollUntilVisible(
      find.widgetWithText(ListTile, 'Logout'),
      200,
    );
    await tester.drag(find.byType(ListView), const Offset(0, -120));
    await tester.pump();
    await tester.tap(find.widgetWithText(ListTile, 'Logout'));
    await tester.pumpAndSettle();

    expect(find.byType(AlertDialog), findsOneWidget);
    await tester.tap(find.widgetWithText(TextButton, 'Cancel'));
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsNothing);

    await tester.scrollUntilVisible(
      find.widgetWithText(ListTile, 'Logout'),
      200,
    );
    await tester.drag(find.byType(ListView), const Offset(0, -120));
    await tester.pump();
    await tester.tap(find.widgetWithText(ListTile, 'Logout'));
    await tester.pumpAndSettle();
    await tester.tap(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.widgetWithText(ElevatedButton, 'Logout'),
      ),
    );
    await tester.pumpAndSettle();

    verify(() => authBloc.add(const LogoutEvent())).called(1);
    expect(find.text('Auth Route'), findsOneWidget);
  });
}
