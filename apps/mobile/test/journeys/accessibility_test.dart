// Every screen on a small phone with the largest common text size: nothing may
// overflow, and a screen reader must have a name for everything that reacts to
// a tap.
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:flutter_app/main.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/screens/home/home_screen.dart';
import 'package:flutter_app/services/session_storage.dart';
import 'package:flutter_app/widgets/auth/social_login_buttons.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../support/fake_api.dart';
import '../support/session.dart';

const _publicRoutes = [
  '/auth',
  '/auth/login',
  '/auth/signup',
  '/auth/forgot-password',
  '/auth/reset-password/uid/token',
  '/auth/verify-email?token=t',
  '/auth/verify-phone?phone=%2B15550100',
];

const _signedInRoutes = [
  '/home',
  '/actions',
  '/settings',
  '/home/chat',
  '/home/subscriptions',
  '/home/store',
  '/home/payments',
  '/home/payments/add',
  '/home/profile',
  '/home/profile/edit',
  '/home/verify-email',
  '/home/settings/faq',
  '/home/settings/support',
  '/home/settings/bug-report',
  '/home/settings/delete-account',
];

Map<String, Object?> _answers() => {
  ...accountAnswers(),
  'GET /api/subscriptions/plans': [
    {
      'id': 'p1',
      'name': 'Professional',
      'description': 'Everything a growing team needs',
      'price': 19.99,
      'currency': 'USD',
      'interval': 'MONTH',
      'features': ['Unlimited projects', 'Priority support'],
    },
  ],
  'GET /api/products': [
    {
      'id': 'c1',
      'name': 'Credits',
      'description': 'One hundred credits',
      'price': 4.99,
      'type': 'CONSUMABLE',
      'credits': 100,
    },
  ],
  'GET /api/settings/faqs': [
    {
      'id': '1',
      'question': 'How do I cancel my subscription?',
      'answer': 'In the settings.',
      'category': 'Billing',
    },
  ],
  'GET /api/chat/config': {'provider': 'polling', 'pollIntervalMs': 60000},
  'GET /api/chat/rooms/default': {'id': 'r1', 'participants': <Object>[]},
  'GET /api/chat/rooms/r1/messages': [
    {
      'id': 'm1',
      'senderId': 'u2',
      'content': 'A message that is long enough to need several lines.',
      'createdAt': '2024-01-01T12:00:00.000Z',
      'timestamp': '2024-01-01T12:00:00.000Z',
    },
  ],
};

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(loadRoboto);
  tearDown(BlocProviders.resetForTests);

  void checkRoute(String route, {required bool signedIn}) {
    testWidgets('$route is usable with large text and a screen reader', (
      tester,
    ) async {
      debugDefaultTargetPlatformOverride = TargetPlatform.linux;
      final semantics = tester.ensureSemantics();
      tester.view.physicalSize = const Size(320, 640);
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearAllTestValues);

      try {
        SessionStorage.resetForTests();
        BlocProviders.setApiClientForTests(FakeApi(_answers()).client);
        if (signedIn) await storeSession(user: User.fromJson(testUserJson));
        await tester.pumpWidget(
          MyApp(
            getInitialUri: () async => null,
            onLink: () => const Stream.empty(),
          ),
        );
        // Not pumpAndSettle: some screens keep a progress indicator.
        await tester.pump(const Duration(seconds: 1));
        GoRouter.of(tester.element(find.byType(Scaffold).first)).go(route);
        for (var i = 0; i < 5; i++) {
          await tester.pump(const Duration(milliseconds: 500));
        }

        expect(tester.takeException(), isNull);
        await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump(const Duration(seconds: 5));
      } finally {
        semantics.dispose();
        debugDefaultTargetPlatformOverride = null;
      }
    });
  }

  testWidgets('the social sign-in buttons have names', (tester) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    final semantics = tester.ensureSemantics();
    try {
      SessionStorage.resetForTests();
      await tester.pumpWidget(
        MaterialApp(
          home: BlocProvider(
            create: (_) => AuthBloc(
              authRepository: AuthRepository(
                apiClient: FakeApi(_answers()).client,
              ),
            ),
            child: const Scaffold(
              body: Row(
                children: [
                  GoogleSignInButton(isSignUp: false),
                  AppleSignInButton(isSignUp: false),
                  FacebookSignInButton(isSignUp: false),
                ],
              ),
            ),
          ),
        ),
      );
      expect(find.byType(InkWell), findsNWidgets(3));
      await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
    } finally {
      semantics.dispose();
      debugDefaultTargetPlatformOverride = null;
    }
  });

  testWidgets('a store opened by a link has a way back', (tester) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.linux;
    try {
      SessionStorage.resetForTests();
      BlocProviders.setApiClientForTests(FakeApi(_answers()).client);
      await storeSession(user: User.fromJson(testUserJson));
      await tester.pumpWidget(
        MyApp(
          getInitialUri: () async => null,
          onLink: () => const Stream.empty(),
        ),
      );
      await tester.pump(const Duration(seconds: 1));
      GoRouter.of(
        tester.element(find.byType(Scaffold).first),
      ).go('/home/store');
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Back'));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.byType(HomeScreen), findsOneWidget);
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump(const Duration(seconds: 5));
    } finally {
      debugDefaultTargetPlatformOverride = null;
    }
  });

  for (final route in _publicRoutes) {
    checkRoute(route, signedIn: false);
  }
  for (final route in _signedInRoutes) {
    checkRoute(route, signedIn: true);
  }
}
