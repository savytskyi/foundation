import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/widgets/profile/state_widgets/profile_error_widget.dart';
import 'package:flutter_app/widgets/profile/state_widgets/profile_loaded_widget.dart';
import 'package:go_router/go_router.dart';

GoRouter _routerFor(User user) {
  return GoRouter(
    routes: [
      GoRoute(
        path: '/',
        builder: (context, state) => ProfileLoadedWidget(user: user),
      ),
      GoRoute(
        path: '/home/profile/edit',
        builder: (context, state) =>
            const Scaffold(body: Text('Edit Profile Route')),
      ),
      GoRoute(
        path: '/home/verify-email',
        builder: (context, state) =>
            const Scaffold(body: Text('Email Verification Route')),
      ),
    ],
  );
}

Future<void> _pumpProfile(WidgetTester tester, User user) async {
  await tester.pumpWidget(MaterialApp.router(routerConfig: _routerFor(user)));
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('ProfileLoadedWidget renders optional profile details', (
    tester,
  ) async {
    await _pumpProfile(
      tester,
      User(
        id: 'user-1',
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        phoneNumber: '+15551234567',
        bio: 'First programmer',
        birthdate: DateTime(1815, 12, 10),
        emailVerified: true,
        emailVerifiedAt: DateTime(2024, 1, 2, 15, 30),
      ),
    );

    expect(find.text('Profile'), findsOneWidget);
    expect(find.text('A'), findsOneWidget);
    expect(find.text('Ada Lovelace'), findsOneWidget);
    expect(find.text('First programmer'), findsOneWidget);
    expect(find.text('December 10, 1815'), findsOneWidget);
    expect(find.text('ada@example.com'), findsOneWidget);
    expect(find.text('+15551234567'), findsOneWidget);
    expect(find.text('Yes'), findsOneWidget);
    expect(find.textContaining('Jan 2, 2024'), findsOneWidget);
    expect(find.byIcon(Icons.verified), findsOneWidget);
    expect(find.text('Verify'), findsNothing);
  });

  testWidgets('ProfileLoadedWidget routes edit action', (tester) async {
    await _pumpProfile(
      tester,
      User(id: 'user-1', name: 'Ada Lovelace', email: 'ada@example.com'),
    );

    await tester.tap(find.byIcon(Icons.edit));
    await tester.pumpAndSettle();

    expect(find.text('Edit Profile Route'), findsOneWidget);
  });

  testWidgets(
    'ProfileLoadedWidget renders profile photo and routes camera action',
    (tester) async {
      final originalOnError = FlutterError.onError;
      FlutterError.onError = (details) {
        if (details.exception is NetworkImageLoadException) {
          return;
        }
        originalOnError?.call(details);
      };
      addTearDown(() => FlutterError.onError = originalOnError);

      await _pumpProfile(
        tester,
        User(
          id: 'user-1',
          name: 'Ada Lovelace',
          email: 'ada@example.com',
          profilePhotoUrl: 'https://example.test/avatar.png',
        ),
      );

      final profileAvatar = tester.widget<CircleAvatar>(
        find.byType(CircleAvatar).first,
      );
      expect(profileAvatar.backgroundImage, isA<NetworkImage>());
      expect(
        (profileAvatar.backgroundImage! as NetworkImage).url,
        'https://example.test/avatar.png',
      );
      expect(profileAvatar.child, isNull);

      await tester.tap(find.byIcon(Icons.camera_alt));
      await tester.pumpAndSettle();

      expect(find.text('Edit Profile Route'), findsOneWidget);
    },
  );

  testWidgets('ProfileLoadedWidget routes unverified email action', (
    tester,
  ) async {
    await _pumpProfile(
      tester,
      User(
        id: 'user-1',
        name: 'Ada Lovelace',
        email: 'ada@example.com',
        emailVerified: false,
      ),
    );

    expect(find.text('No'), findsOneWidget);

    await tester.tap(find.text('Verify'));
    await tester.pumpAndSettle();

    expect(find.text('Email Verification Route'), findsOneWidget);
  });

  testWidgets('ProfileErrorWidget shows errors and invokes retry', (
    tester,
  ) async {
    var retried = false;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ProfileErrorWidget(
            message: 'Profile unavailable',
            onRetry: () => retried = true,
          ),
        ),
      ),
    );

    expect(find.text('Profile unavailable'), findsOneWidget);
    expect(find.byIcon(Icons.error), findsOneWidget);
    await tester.tap(find.text('Retry'));
    expect(retried, isTrue);
  });
}
