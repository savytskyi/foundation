import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/models/consent_model.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/screens/auth/login_home_screen.dart';
import 'package:flutter_app/screens/settings/privacy_choices_screen.dart';
import 'package:flutter_app/screens/settings/settings_screen.dart';
import 'package:flutter_app/services/consent_service.dart';
import 'package:flutter_app/services/session_storage.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../../support/fake_api.dart';

class _MockAuthBloc extends MockBloc<AuthEvent, AuthState>
    implements AuthBloc {}

void main() {
  late FakeApi api;

  setUp(() {
    SessionStorage.resetForTests();
    ConsentService().resetForTests(isAvailable: true);
    api = FakeApi({'PUT /api/users/consent': <String, Object>{}});
  });

  Widget app(Widget home, AuthState state) {
    final bloc = _MockAuthBloc();
    whenListen(bloc, const Stream<AuthState>.empty(), initialState: state);
    final router = GoRouter(
      routes: [
        GoRoute(path: '/', builder: (_, _) => home),
        for (final path in [
          '/auth/privacy-choices',
          '/home/settings/privacy-choices',
        ])
          GoRoute(path: path, builder: (_, _) => const PrivacyChoicesScreen()),
      ],
    );
    return RepositoryProvider(
      create: (_) => AuthRepository(apiClient: api.client),
      child: BlocProvider<AuthBloc>.value(
        value: bloc,
        child: MaterialApp.router(routerConfig: router),
      ),
    );
  }

  final signedIn = AuthAuthenticated(
    user: User(id: 'u1', name: 'Ann'),
  );

  Finder choice(String title) => find.widgetWithText(SwitchListTile, title);
  bool isOn(WidgetTester tester, String title) =>
      tester.widget<SwitchListTile>(choice(title)).value;

  for (final (name, home, state) in [
    ('settings', const SettingsScreen(), signedIn as AuthState),
    ('sign-in screen', const LoginHomeScreen(), const AuthUnauthenticated()),
  ]) {
    testWidgets('the $name leads to two switches that are off', (tester) async {
      await tester.pumpWidget(app(home, state));
      final entry = find.text('Privacy choices');
      await tester.ensureVisible(entry);
      await tester.tap(entry);
      await tester.pumpAndSettle();

      expect(isOn(tester, 'Analytics'), isFalse);
      expect(isOn(tester, 'Marketing'), isFalse);
    });

    testWidgets('the $name has no entry without optional tools', (
      tester,
    ) async {
      ConsentService().resetForTests(isAvailable: false);
      await tester.pumpWidget(app(home, state));
      expect(find.text('Privacy choices'), findsNothing);
    });
  }

  testWidgets('a signed-out choice stays on the device', (tester) async {
    await tester.pumpWidget(
      app(const PrivacyChoicesScreen(), const AuthUnauthenticated()),
    );
    await tester.tap(choice('Analytics'));
    await tester.pumpAndSettle();

    expect(isOn(tester, 'Analytics'), isTrue);
    expect(isOn(tester, 'Marketing'), isFalse);
    expect(
      ConsentService().choiceForNewAccount,
      const Consent(analytics: true),
    );
    expect(api.requests, isEmpty);
  });

  testWidgets('says so when the account could not be updated', (tester) async {
    await tester.pumpWidget(app(const PrivacyChoicesScreen(), signedIn));
    await tester.tap(choice('Marketing'));
    await tester.runAsync(settle);
    await tester.pumpAndSettle();
    expect(api.requests, ['PUT /api/users/consent']);
    expect(find.byType(SnackBar), findsNothing);

    api.isOnline = false;
    await tester.tap(choice('Marketing'));
    await tester.runAsync(settle);
    await tester.pumpAndSettle();
    expect(isOn(tester, 'Marketing'), isFalse);
    expect(find.textContaining('could not save it'), findsOneWidget);
  });
}
