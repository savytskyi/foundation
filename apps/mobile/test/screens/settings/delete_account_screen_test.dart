import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/profile/profile_bloc.dart';
import 'package:flutter_app/blocs/profile/profile_event.dart';
import 'package:flutter_app/blocs/profile/profile_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/screens/settings/delete_account_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockProfileBloc extends MockBloc<ProfileEvent, ProfileState>
    implements ProfileBloc {}

class FakeAuthEvent extends Fake implements AuthEvent {}

class FakeProfileEvent extends Fake implements ProfileEvent {}

void main() {
  final user = User(id: 'user-1', name: 'Test User', email: 'test@example.com');

  setUpAll(() {
    registerFallbackValue(FakeAuthEvent());
    registerFallbackValue(FakeProfileEvent());
  });

  Widget buildSubject({
    required AuthBloc authBloc,
    required ProfileBloc profileBloc,
    String initialLocation = '/delete-account',
  }) {
    final router = GoRouter(
      initialLocation: initialLocation,
      routes: [
        GoRoute(
          path: '/home',
          builder: (context, state) => Scaffold(
            body: Center(
              child: ElevatedButton(
                onPressed: () => context.push('/delete-account'),
                child: const Text('Open delete account'),
              ),
            ),
          ),
        ),
        GoRoute(
          path: '/delete-account',
          builder: (context, state) => MultiBlocProvider(
            providers: [
              BlocProvider<AuthBloc>.value(value: authBloc),
              BlocProvider<ProfileBloc>.value(value: profileBloc),
            ],
            child: const DeleteAccountScreen(),
          ),
        ),
        GoRoute(
          path: '/auth',
          builder: (context, state) => const Scaffold(body: Text('Auth')),
        ),
      ],
    );

    return MaterialApp.router(routerConfig: router);
  }

  void stubAuthBloc(MockAuthBloc authBloc) {
    final authenticated = AuthAuthenticated(user: user);
    when(() => authBloc.state).thenReturn(authenticated);
    whenListen(
      authBloc,
      const Stream<AuthState>.empty(),
      initialState: authenticated,
    );
  }

  testWidgets('submits delete account event for the authenticated user', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();

    stubAuthBloc(authBloc);
    when(() => profileBloc.state).thenReturn(const ProfileInitial());
    whenListen(
      profileBloc,
      const Stream<ProfileState>.empty(),
      initialState: const ProfileInitial(),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Password'),
      'password123',
    );
    await tester.enterText(
      find.widgetWithText(TextFormField, 'Type DELETE to confirm'),
      'DELETE',
    );
    await tester.ensureVisible(find.byType(CheckboxListTile));
    await tester.tap(find.byType(CheckboxListTile));
    await tester.pump();

    await tester.ensureVisible(find.text('Delete My Account'));
    await tester.tap(find.text('Delete My Account'));
    await tester.pumpAndSettle();

    await tester.tap(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.widgetWithText(ElevatedButton, 'Delete My Account'),
      ),
    );
    await tester.pump();

    verify(
      () => profileBloc.add(
        const DeleteAccountEvent(userId: 'user-1', password: 'password123'),
      ),
    ).called(1);
  });

  testWidgets('submits null password when password field is left blank', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();

    stubAuthBloc(authBloc);
    when(() => profileBloc.state).thenReturn(const ProfileInitial());
    whenListen(
      profileBloc,
      const Stream<ProfileState>.empty(),
      initialState: const ProfileInitial(),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Type DELETE to confirm'),
      'DELETE',
    );
    await tester.ensureVisible(find.byType(CheckboxListTile));
    await tester.tap(find.byType(CheckboxListTile));
    await tester.pump();

    await tester.ensureVisible(find.text('Delete My Account'));
    await tester.tap(find.text('Delete My Account'));
    await tester.pumpAndSettle();

    await tester.tap(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.widgetWithText(ElevatedButton, 'Delete My Account'),
      ),
    );
    await tester.pump();

    verify(
      () => profileBloc.add(const DeleteAccountEvent(userId: 'user-1')),
    ).called(1);
  });

  testWidgets('does not delete when final confirmation is cancelled', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();

    stubAuthBloc(authBloc);
    when(() => profileBloc.state).thenReturn(const ProfileInitial());
    whenListen(
      profileBloc,
      const Stream<ProfileState>.empty(),
      initialState: const ProfileInitial(),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Type DELETE to confirm'),
      'DELETE',
    );
    await tester.ensureVisible(find.byType(CheckboxListTile));
    await tester.tap(find.byType(CheckboxListTile));
    await tester.pump();

    await tester.ensureVisible(find.text('Delete My Account'));
    await tester.tap(find.text('Delete My Account'));
    await tester.pumpAndSettle();

    await tester.tap(find.widgetWithText(TextButton, 'Cancel'));
    await tester.pumpAndSettle();

    expect(find.byType(AlertDialog), findsNothing);
    expect(find.text('Delete Account'), findsOneWidget);
    verifyNever(() => profileBloc.add(any()));
  });

  testWidgets('keeps delete disabled until consequences are acknowledged', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();

    stubAuthBloc(authBloc);
    when(() => profileBloc.state).thenReturn(const ProfileInitial());
    whenListen(
      profileBloc,
      const Stream<ProfileState>.empty(),
      initialState: const ProfileInitial(),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Type DELETE to confirm'),
      'DELETE',
    );

    await tester.ensureVisible(find.text('Delete My Account'));
    final deleteButton = tester.widget<ElevatedButton>(
      find.widgetWithText(ElevatedButton, 'Delete My Account'),
    );

    expect(deleteButton.onPressed, isNull);
  });

  testWidgets('keeps delete disabled until confirmation text is exact', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();

    stubAuthBloc(authBloc);
    when(() => profileBloc.state).thenReturn(const ProfileInitial());
    whenListen(
      profileBloc,
      const Stream<ProfileState>.empty(),
      initialState: const ProfileInitial(),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    await tester.enterText(
      find.widgetWithText(TextFormField, 'Type DELETE to confirm'),
      'delete',
    );
    await tester.ensureVisible(find.byType(CheckboxListTile));
    await tester.tap(find.byType(CheckboxListTile));
    await tester.pump();

    await tester.ensureVisible(find.text('Delete My Account'));
    final deleteButton = tester.widget<ElevatedButton>(
      find.widgetWithText(ElevatedButton, 'Delete My Account'),
    );

    expect(deleteButton.onPressed, isNull);
  });

  testWidgets('cancel button leaves the screen before deletion starts', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();

    stubAuthBloc(authBloc);
    when(() => profileBloc.state).thenReturn(const ProfileInitial());
    whenListen(
      profileBloc,
      const Stream<ProfileState>.empty(),
      initialState: const ProfileInitial(),
    );

    await tester.pumpWidget(
      buildSubject(
        authBloc: authBloc,
        profileBloc: profileBloc,
        initialLocation: '/home',
      ),
    );

    await tester.tap(find.text('Open delete account'));
    await tester.pumpAndSettle();
    expect(find.text('Delete Account'), findsOneWidget);

    await tester.ensureVisible(find.widgetWithText(OutlinedButton, 'Cancel'));
    await tester.tap(find.widgetWithText(OutlinedButton, 'Cancel'));
    await tester.pumpAndSettle();

    expect(find.text('Open delete account'), findsOneWidget);
    verifyNever(() => profileBloc.add(any()));
  });

  testWidgets('disables cancel while deletion is in progress', (tester) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();

    stubAuthBloc(authBloc);
    when(() => profileBloc.state).thenReturn(const ProfileDeleting());
    whenListen(
      profileBloc,
      const Stream<ProfileState>.empty(),
      initialState: const ProfileDeleting(),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    await tester.ensureVisible(find.widgetWithText(OutlinedButton, 'Cancel'));
    final cancelButton = tester.widget<OutlinedButton>(
      find.widgetWithText(OutlinedButton, 'Cancel'),
    );

    expect(cancelButton.onPressed, isNull);
  });

  testWidgets('back button is ignored while deletion is in progress', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();

    stubAuthBloc(authBloc);
    when(() => profileBloc.state).thenReturn(const ProfileDeleting());
    whenListen(
      profileBloc,
      const Stream<ProfileState>.empty(),
      initialState: const ProfileDeleting(),
    );

    await tester.pumpWidget(
      buildSubject(
        authBloc: authBloc,
        profileBloc: profileBloc,
        initialLocation: '/home',
      ),
    );

    await tester.tap(find.text('Open delete account'));
    await tester.pump();
    await tester.pump(const Duration(seconds: 1));
    await tester.tap(find.byIcon(Icons.arrow_back_ios));
    await tester.pump();

    expect(find.text('Delete Account'), findsOneWidget);
    expect(find.text('Open delete account'), findsNothing);
  });

  testWidgets('logs out and navigates to auth when deletion succeeds', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();

    stubAuthBloc(authBloc);
    when(() => profileBloc.state).thenReturn(const ProfileDeleting());
    whenListen(
      profileBloc,
      Stream<ProfileState>.value(
        const ProfileDeleted(activeStoreSubscriptions: ['APPLE']),
      ),
      initialState: const ProfileDeleting(),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );
    await tester.pump();

    verify(() => authBloc.add(const SessionEndedEvent())).called(1);

    await tester.pumpAndSettle();
    expect(find.text('Auth'), findsOneWidget);
  });

  testWidgets('shows an error and does not log out when deletion fails', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();

    stubAuthBloc(authBloc);
    when(() => profileBloc.state).thenReturn(const ProfileDeleting());
    whenListen(
      profileBloc,
      Stream<ProfileState>.value(const ProfileError(message: 'failed')),
      initialState: const ProfileDeleting(),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );
    await tester.pump();

    expect(find.text('Failed to delete account: failed'), findsOneWidget);
    verifyNever(() => authBloc.add(const SessionEndedEvent()));
  });
}
