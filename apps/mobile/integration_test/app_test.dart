// The real app on a simulator or emulator, with real storage and a real
// network, against `npm run sandbox -w apps/api`. See docs/DEVICE_TESTS.md.
import 'package:flutter/material.dart';
import 'package:flutter_app/main.dart' as app;
import 'package:flutter_app/screens/settings/settings_screen.dart';
import 'package:flutter_app/services/session_storage.dart';
import 'package:flutter_app/widgets/common/app_sidebar.dart';
import 'package:flutter_app/widgets/common/custom_button.dart';
import 'package:flutter_app/widgets/common/custom_textfield.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:integration_test/integration_test.dart';

const _password = 'sandbox-password';

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  final welcome = find.text('Login with Email or Phone Number');
  final shell = find.byWidgetPredicate(
    (widget) =>
        widget is BottomNavigationBar ||
        (widget is AppSidebar && widget.isLargeScreen),
  );

  /// Real requests take a while, and a spinner never settles.
  Future<void> waitFor(WidgetTester tester, Finder finder) async {
    final end = DateTime.now().add(const Duration(seconds: 40));
    while (finder.evaluate().isEmpty) {
      if (DateTime.now().isAfter(end)) {
        final texts = find.byType(Text).evaluate().map((element) {
          return (element.widget as Text).data;
        });
        fail('Not on the screen: $finder. Texts there: ${texts.toList()}');
      }
      await tester.pump(const Duration(milliseconds: 100));
    }
    // Lets a page transition end, so that taps reach the new page.
    await tester.pump(const Duration(milliseconds: 600));
  }

  Future<void> tapOn(WidgetTester tester, Finder finder) async {
    await waitFor(tester, finder);
    await tester.ensureVisible(finder.last);
    await tester.pump(const Duration(milliseconds: 400));
    await tester.tap(finder.last);
    await tester.pump(const Duration(milliseconds: 600));
  }

  Future<void> fill(WidgetTester tester, String label, String value) async {
    final field = find.widgetWithText(CustomTextField, label);
    await waitFor(tester, field);
    await tester.ensureVisible(field);
    await tester.enterText(field, value);
    await tester.pump();
  }

  Future<void> openSignedOut(WidgetTester tester) async {
    await SessionStorage().clear();
    SessionStorage.resetForTests();
    await app.main();
    await waitFor(tester, welcome);
  }

  Future<void> signIn(
    WidgetTester tester,
    String email,
    String password,
  ) async {
    await fill(tester, 'Email', email);
    await fill(tester, 'Password', password);
    await tapOn(tester, find.widgetWithText(CustomButton, 'Sign In'));
  }

  void go(WidgetTester tester, String route) =>
      GoRouter.of(tester.element(find.byType(Scaffold).first)).go(route);

  testWidgets('sign up, look around, delete the account', (tester) async {
    await openSignedOut(tester);
    final email = 'device-${DateTime.now().microsecondsSinceEpoch}@example.com';

    await tapOn(tester, find.text('Sign up'));
    await fill(tester, 'Full Name', 'Device Test');
    await fill(tester, 'Email', email);
    await fill(tester, 'Password', _password);
    await fill(tester, 'Confirm Password', _password);
    await tapOn(tester, find.byType(Checkbox));
    await tapOn(tester, find.widgetWithText(CustomButton, 'Sign Up'));
    await waitFor(tester, shell);
    expect(find.textContaining('Device Test'), findsWidgets);

    await tapOn(tester, find.text('Actions'));
    await tapOn(tester, find.text('Settings'));
    await tapOn(tester, find.text('FAQs'));
    await tapOn(tester, find.byIcon(Icons.arrow_back_ios));
    await waitFor(tester, find.text('Contact Support'));

    await tester.scrollUntilVisible(
      find.text('Delete Account'),
      200,
      scrollable: find
          .descendant(
            of: find.byType(SettingsScreen),
            matching: find.byType(Scrollable),
          )
          .first,
    );
    await tapOn(tester, find.text('Delete Account'));
    final delete = find.widgetWithText(CustomButton, 'Delete My Account');
    await waitFor(tester, delete);
    await fill(tester, 'Password', _password);
    await fill(tester, 'Type DELETE to confirm', 'DELETE');
    await tapOn(tester, find.byType(CheckboxListTile));
    await tapOn(tester, delete);
    await tapOn(
      tester,
      find.widgetWithText(ElevatedButton, 'Delete My Account'),
    );
    await waitFor(tester, welcome);
    expect(await SessionStorage().read(), isNull);

    // The account is gone on the server too.
    await tapOn(tester, welcome);
    await signIn(tester, email, _password);
    await waitFor(tester, find.textContaining('Invalid'));
    expect(shell, findsNothing);
  });

  // Last, because it leaves the session for the restart checks.
  testWidgets('a wrong password can be corrected', (tester) async {
    await openSignedOut(tester);
    await tapOn(tester, welcome);
    await signIn(tester, 'customer@example.com', 'wrong-password');
    await waitFor(tester, find.textContaining('Invalid'));

    await signIn(tester, 'customer@example.com', _password);
    await waitFor(tester, shell);
    expect(await SessionStorage().read(), isNotNull);

    // Every page that a link can open.
    for (final route in [
      '/home/profile',
      '/home/chat',
      '/home/subscriptions',
      '/home/payments',
      '/home/store',
      '/home/settings/faq',
      '/home/settings/support',
    ]) {
      go(tester, route);
      await tester.pump(const Duration(seconds: 1));
      expect(tester.takeException(), isNull, reason: route);
    }
  });
}
