import 'dart:convert';
import 'dart:io';

import 'package:bloc_test/bloc_test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:flutter_app/blocs/store/store_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/config/app_config.dart';
import 'package:flutter_app/config/app_router.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/deeplink_parser.dart';
import 'package:flutter_app/widgets/common/app_sidebar.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/io_client.dart';
import 'package:mocktail/mocktail.dart';
import 'package:package_info_plus/package_info_plus.dart';

const _apiUrl = String.fromEnvironment('ECO_API_URL');
const _controlUrl = String.fromEnvironment('ECO_CONTROL_URL');

class _AuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

void main() {
  for (final width in [390.0, 1280.0]) {
    testWidgets('billing-free navigation at width $width', (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = Size(width, 850);
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });
      final bloc = _AuthBloc();
      final state = AuthAuthenticated(
        user: User(id: 'test', name: 'Tester'),
      );
      when(() => bloc.state).thenReturn(state);
      whenListen(bloc, const Stream<AuthState>.empty(), initialState: state);
      late AppRouter router;
      await tester.pumpWidget(
        BlocProvider<AuthBloc>.value(
          value: bloc,
          child: Builder(
            builder: (context) {
              router = AppRouter(context);
              return MaterialApp.router(routerConfig: router.router);
            },
          ),
        ),
      );
      addTearDown(() => router.dispose());
      await tester.pumpAndSettle();
      expect(find.text('Welcome, Tester!'), findsOneWidget);

      if (width < 768) {
        await tester.tap(find.byTooltip('Open menu'));
        await tester.pumpAndSettle();
      }
      expect(find.byType(AppSidebar), findsOneWidget);
      expect(find.widgetWithText(ListTile, 'Settings'), findsOneWidget);
      expect(
        find.widgetWithText(ListTile, 'Actions'),
        AppConfig.sampleActionsEnabled ? findsOneWidget : findsNothing,
      );
      expect(find.text('Store'), findsNothing);
      expect(find.text('Subscriptions'), findsNothing);

      final parser = DeeplinkParser(webHost: 'app.example.com');
      for (final destination in [
        '/store',
        '/home/subscriptions/',
        '/home/payments?source=push',
      ]) {
        expect(parser.parseRoute(destination), isNull);
        expect(
          parser.parseDeeplinkToRoute(
            Uri.parse('https://app.example.com$destination'),
          ),
          isNull,
        );
        expect(
          parser.parseDeeplinkToRoute(
            Uri.parse('${AppConfig.deepLinkScheme}://$destination'),
          ),
          isNull,
        );
      }
      expect(parser.parseRoute('/profile'), '/home/profile');
      router.router.go('/home/payments/add');
      await tester.pumpAndSettle();
      expect(router.router.routeInformationProvider.value.uri.path, '/home');
      expect(find.text('Welcome, Tester!'), findsOneWidget);

      router.router.go('/settings');
      await tester.pumpAndSettle();
      expect(find.text('View and edit your profile'), findsOneWidget);

      if (!AppConfig.sampleActionsEnabled) {
        router.router.go('/actions');
        await tester.pumpAndSettle();
        expect(find.text('UI Elements Test'), findsOneWidget);
        expect(find.textContaining('under construction'), findsNothing);
      }
      await tester.pumpWidget(const SizedBox.shrink());
    }, skip: AppConfig.billingEnabled);
  }

  test(
    'billing-free composition and sign-in use a backend without billing',
    () async {
      expect(AppConfig.billingEnabled, isFalse);
      expect(
        BlocProviders.providers.whereType<BlocProvider<StoreBloc>>(),
        isEmpty,
      );
      expect(
        BlocProviders.providers.whereType<BlocProvider<SubscriptionBloc>>(),
        isEmpty,
      );

      HttpOverrides.global = null;
      PackageInfo.setMockInitialValues(
        appName: 'Billing-free smoke',
        packageName: 'com.audit.app',
        version: '1',
        buildNumber: '1',
        buildSignature: '',
      );
      final client = IOClient(HttpClient());
      addTearDown(client.close);
      final response = await client.post(
        Uri.parse('$_controlUrl/customer'),
        body: '{}',
      );
      expect(response.statusCode, 200);
      final credentials = jsonDecode(response.body) as Map<String, dynamic>;
      final api = ApiClient(baseUrl: _apiUrl, httpClient: client);
      final accounts = AuthRepository(apiClient: api, httpClient: client);
      final result = await accounts.login(
        credentials['email'] as String,
        credentials['password'] as String,
      );
      expect(result.email, credentials['email']);
      final routes = await client.get(
        Uri.parse('$_apiUrl/api/payments/payment-methods'),
      );
      expect(routes.statusCode, 404);
    },
    skip: _apiUrl.isEmpty,
  );
}
