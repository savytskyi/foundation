import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/widgets/common/app_sidebar.dart';
import 'package:go_router/go_router.dart';
import 'package:mocktail/mocktail.dart';

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

Widget _routeText(String text) {
  return Scaffold(body: Text(text));
}

GoRouter _routerFor({
  bool isCollapsed = false,
  bool isLargeScreen = false,
  VoidCallback? onToggle,
}) {
  return GoRouter(
    initialLocation: '/home/store',
    routes: [
      GoRoute(
        path: '/auth',
        builder: (context, state) => _routeText('Auth Route'),
      ),
      GoRoute(
        path: '/home',
        builder: (context, state) => _routeText('Home Route'),
      ),
      GoRoute(
        path: '/actions',
        builder: (context, state) => _routeText('Actions Route'),
      ),
      GoRoute(
        path: '/home/chat',
        builder: (context, state) => _routeText('Chat Route'),
      ),
      GoRoute(
        path: '/home/subscriptions',
        builder: (context, state) => _routeText('Subscriptions Route'),
      ),
      GoRoute(
        path: '/home/store',
        builder: (context, state) => Scaffold(
          body: AppSidebar(
            isCollapsed: isCollapsed,
            isLargeScreen: isLargeScreen,
            onToggle: onToggle,
          ),
        ),
      ),
      GoRoute(
        path: '/settings',
        builder: (context, state) => _routeText('Settings Route'),
      ),
    ],
  );
}

Future<void> _pumpSidebar(
  WidgetTester tester, {
  required AuthBloc authBloc,
  bool isCollapsed = false,
  bool isLargeScreen = false,
  VoidCallback? onToggle,
}) async {
  await tester.binding.setSurfaceSize(const Size(1024, 900));
  addTearDown(() async {
    await tester.binding.setSurfaceSize(null);
  });

  await tester.pumpWidget(
    BlocProvider<AuthBloc>.value(
      value: authBloc,
      child: MaterialApp.router(
        routerConfig: _routerFor(
          isCollapsed: isCollapsed,
          isLargeScreen: isLargeScreen,
          onToggle: onToggle,
        ),
      ),
    ),
  );
}

void _stubAuthenticatedUser(MockAuthBloc authBloc, User user) {
  when(() => authBloc.state).thenReturn(AuthAuthenticated(user: user));
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late MockAuthBloc authBloc;

  setUp(() {
    authBloc = MockAuthBloc();
    _stubAuthenticatedUser(
      authBloc,
      User(id: 'user-1', name: 'Ada Lovelace', email: 'ada@example.com'),
    );
  });

  testWidgets('AppSidebar shows authenticated user and selected route', (
    tester,
  ) async {
    await _pumpSidebar(tester, authBloc: authBloc);

    expect(find.text('Ada Lovelace'), findsOneWidget);
    expect(find.text('ada@example.com'), findsOneWidget);

    final storeTile = tester.widget<ListTile>(
      find.widgetWithText(ListTile, 'Store'),
    );
    expect(storeTile.selected, isTrue);
  });

  testWidgets('AppSidebar navigates to selected destination', (tester) async {
    await _pumpSidebar(tester, authBloc: authBloc);

    await tester.tap(find.widgetWithText(ListTile, 'Actions'));
    await tester.pumpAndSettle();

    expect(find.text('Actions Route'), findsOneWidget);
  });

  testWidgets('AppSidebar collapsed mode hides labels and toggles expansion', (
    tester,
  ) async {
    var toggled = false;

    await _pumpSidebar(
      tester,
      authBloc: authBloc,
      isCollapsed: true,
      isLargeScreen: true,
      onToggle: () {
        toggled = true;
      },
    );

    expect(find.text('Ada Lovelace'), findsNothing);
    expect(find.byTooltip('Expand sidebar'), findsOneWidget);

    await tester.tap(find.byTooltip('Expand sidebar'));
    await tester.pump();

    expect(toggled, isTrue);
  });

  testWidgets(
    'AppSidebar renders profile photos in expanded and collapsed mode',
    (tester) async {
      final originalOnError = FlutterError.onError;
      FlutterError.onError = (details) {
        if (details.exception is NetworkImageLoadException) {
          return;
        }
        originalOnError?.call(details);
      };
      addTearDown(() => FlutterError.onError = originalOnError);

      _stubAuthenticatedUser(
        authBloc,
        User(
          id: 'user-1',
          name: 'Ada Lovelace',
          email: 'ada@example.com',
          profilePhotoUrl: 'https://example.test/avatar.png',
        ),
      );

      await _pumpSidebar(tester, authBloc: authBloc);

      final expandedAvatar = tester.widget<CircleAvatar>(
        find.byType(CircleAvatar),
      );
      expect(expandedAvatar.backgroundImage, isA<NetworkImage>());
      expect(
        (expandedAvatar.backgroundImage! as NetworkImage).url,
        'https://example.test/avatar.png',
      );
      expect(expandedAvatar.child, isNull);

      await _pumpSidebar(
        tester,
        authBloc: authBloc,
        isCollapsed: true,
        isLargeScreen: true,
      );

      final collapsedAvatar = tester.widget<CircleAvatar>(
        find.byType(CircleAvatar),
      );
      expect(collapsedAvatar.backgroundImage, isA<NetworkImage>());
      expect(collapsedAvatar.child, isNull);
    },
  );

  testWidgets('AppSidebar collapsed navigation opens destinations', (
    tester,
  ) async {
    await _pumpSidebar(
      tester,
      authBloc: authBloc,
      isCollapsed: true,
      isLargeScreen: true,
    );

    await tester.tap(find.byTooltip('Chat'));
    await tester.pumpAndSettle();

    expect(find.text('Chat Route'), findsOneWidget);
  });

  testWidgets('AppSidebar confirms logout before dispatching LogoutEvent', (
    tester,
  ) async {
    await _pumpSidebar(tester, authBloc: authBloc);

    await tester.tap(find.widgetWithText(ListTile, 'Logout'));
    await tester.pumpAndSettle();

    expect(find.text('Are you sure you want to logout?'), findsOneWidget);

    await tester.tap(find.widgetWithText(ElevatedButton, 'Logout'));
    await tester.pumpAndSettle();

    verify(() => authBloc.add(const LogoutEvent())).called(1);
    expect(find.text('Auth Route'), findsOneWidget);
  });

  testWidgets('AppSidebar collapsed logout can be cancelled', (tester) async {
    await _pumpSidebar(
      tester,
      authBloc: authBloc,
      isCollapsed: true,
      isLargeScreen: true,
    );

    await tester.tap(find.byTooltip('Logout'));
    await tester.pumpAndSettle();

    expect(find.text('Are you sure you want to logout?'), findsOneWidget);

    await tester.tap(find.widgetWithText(TextButton, 'Cancel'));
    await tester.pumpAndSettle();

    expect(find.text('Are you sure you want to logout?'), findsNothing);
    verifyNever(() => authBloc.add(const LogoutEvent()));
  });
}
