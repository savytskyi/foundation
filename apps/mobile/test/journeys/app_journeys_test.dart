// The whole app with its real router, blocs, repositories and storage. Only the
// network is fake.
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:flutter_app/main.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/screens/settings/settings_screen.dart';
import 'package:flutter_app/services/session_storage.dart';
import 'package:flutter_app/widgets/common/custom_button.dart';
import 'package:flutter_app/widgets/common/custom_textfield.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import '../support/fake_api.dart';
import '../support/session.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(loadRoboto);

  late FakeApi api;

  /// Inside the test, so that everything runs on its fake clock.
  Future<void> prepare({required bool signedIn}) async {
    SessionStorage.resetForTests();
    api = FakeApi({
      ...accountAnswers(),
      'POST /api/auth/login': {
        'access': 'access-1',
        'refresh': 'refresh-1',
        'user': testUserJson,
      },
      'POST /api/auth/logout': {'success': true},
    });
    final authRepository = AuthRepository(
      apiClient: api.client,
      httpClient: api.httpClient,
    );
    api.client.setTokenRefreshCallback(authRepository.refreshSession);
    BlocProviders.setApiClientForTests(
      api.client,
      authRepository: authRepository,
    );
    if (signedIn) await storeSession(user: User.fromJson(testUserJson));
  }

  tearDown(BlocProviders.resetForTests);

  Future<void> openApp(WidgetTester tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MyApp(
        getInitialUri: () async => null,
        onLink: () => const Stream.empty(),
      ),
    );
    await tester.pumpAndSettle();
  }

  // The user's name is on every screen of the signed-in area.
  final home = find.textContaining('Ann');
  final welcome = find.text("Don't have an account?");

  testWidgets('sign in, then sign out', (tester) async {
    await prepare(signedIn: false);
    await openApp(tester);
    expect(welcome, findsOneWidget);
    await tester.tap(find.text('Login with Email or Phone Number'));
    await tester.pumpAndSettle();

    await tester.enterText(
      find.widgetWithText(CustomTextField, 'Email'),
      'ann@example.com',
    );
    await tester.enterText(
      find.widgetWithText(CustomTextField, 'Password'),
      'password-1',
    );
    final signIn = find.widgetWithText(CustomButton, 'Sign In');
    await tester.ensureVisible(signIn);
    await tester.tap(signIn);
    await tester.pumpAndSettle();
    expect(home, findsWidgets);
    expect((await storedSession())?.access, 'access-1');

    await tester.tap(find.text('Settings').last);
    await tester.pumpAndSettle();
    final logout = find.text('Logout');
    await tester.scrollUntilVisible(
      logout,
      200,
      scrollable: find
          .descendant(
            of: find.byType(SettingsScreen),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    await tester.tap(logout);
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(ElevatedButton, 'Logout'));
    await tester.pumpAndSettle();
    expect(welcome, findsOneWidget);
    expect(await storedSession(), isNull);
    expect(api.requests, contains('POST /api/auth/logout'));
  });

  testWidgets('without a network the user stays signed in', (tester) async {
    await prepare(signedIn: true);
    api.isOnline = false;
    await openApp(tester);

    expect(home, findsWidgets);
    expect(await storedSession(), isNotNull);
  });

  testWidgets('a slow network does not show the sign-in screen', (
    tester,
  ) async {
    await prepare(signedIn: true);
    final answer = api.hold('GET /api/users/me');
    await openApp(tester);
    expect(home, findsWidgets);
    answer.complete();
    await tester.pumpAndSettle();
  });

  testWidgets('a session the server ended leads to the sign-in screen', (
    tester,
  ) async {
    await prepare(signedIn: true);
    api.answers['GET /api/users/me'] = http.Response('{}', 401);
    api.answers['POST /api/auth/refresh'] = http.Response('{}', 401);
    await openApp(tester);

    expect(api.requests, contains('POST /api/auth/refresh'));
    expect(home, findsNothing);
    expect(await storedSession(), isNull);
  });
}
