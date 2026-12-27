import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/profile/profile_bloc.dart';
import 'package:flutter_app/blocs/profile/profile_event.dart';
import 'package:flutter_app/blocs/profile/profile_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/screens/profile/profile_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockProfileBloc extends MockBloc<ProfileEvent, ProfileState>
    implements ProfileBloc {}

class FakeProfileEvent extends Fake implements ProfileEvent {}

void main() {
  final user = User(id: 'user-1', name: 'Test User', email: 'test@example.com');

  setUpAll(() {
    registerFallbackValue(FakeProfileEvent());
  });

  void stubAuthBloc(MockAuthBloc authBloc, AuthState state) {
    when(() => authBloc.state).thenReturn(state);
    whenListen(authBloc, const Stream<AuthState>.empty(), initialState: state);
  }

  void stubProfileBloc(
    MockProfileBloc profileBloc, {
    required ProfileState initialState,
    Stream<ProfileState> stream = const Stream<ProfileState>.empty(),
  }) {
    when(() => profileBloc.state).thenReturn(initialState);
    whenListen(profileBloc, stream, initialState: initialState);
  }

  Widget buildSubject({
    required AuthBloc authBloc,
    required ProfileBloc profileBloc,
  }) {
    return MultiBlocProvider(
      providers: [
        BlocProvider<AuthBloc>.value(value: authBloc),
        BlocProvider<ProfileBloc>.value(value: profileBloc),
      ],
      child: const MaterialApp(home: ProfileScreen()),
    );
  }

  testWidgets('loads authenticated user profile on mount', (tester) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubProfileBloc(profileBloc, initialState: const ProfileLoading());

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );

    verify(
      () => profileBloc.add(const LoadUserProfileEvent(userId: 'user-1')),
    ).called(1);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
  });

  testWidgets('retries loading the signed-in profile after a failure', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();
    stubAuthBloc(authBloc, AuthAuthenticated(user: user));
    stubProfileBloc(
      profileBloc,
      initialState: const ProfileError(message: 'Profile failed'),
    );

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );
    await tester.tap(find.text('Retry'));

    verify(
      () => profileBloc.add(const LoadUserProfileEvent(userId: 'user-1')),
    ).called(2);
  });

  testWidgets('renders loaded error and empty states', (tester) async {
    final authBloc = MockAuthBloc();
    final profileBloc = MockProfileBloc();
    stubAuthBloc(authBloc, const AuthUnauthenticated());
    stubProfileBloc(profileBloc, initialState: ProfileLoaded(user: user));

    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: profileBloc),
    );
    expect(find.text('Test User'), findsOneWidget);
    verifyNever(() => profileBloc.add(any()));

    final errorBloc = MockProfileBloc();
    stubProfileBloc(
      errorBloc,
      initialState: const ProfileError(message: 'Profile failed'),
    );
    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: errorBloc),
    );
    expect(find.text('Profile failed'), findsOneWidget);

    final initialBloc = MockProfileBloc();
    stubProfileBloc(initialBloc, initialState: const ProfileInitial());
    await tester.pumpWidget(
      buildSubject(authBloc: authBloc, profileBloc: initialBloc),
    );
    expect(find.text('Profile failed'), findsNothing);
    expect(find.text('Test User'), findsNothing);
  });
}
