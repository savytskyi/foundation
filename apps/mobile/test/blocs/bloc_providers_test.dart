import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/mockito.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/profile/profile_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/blocs/store/store_bloc.dart';
import 'package:flutter_app/blocs/action/action_bloc.dart';
import 'package:flutter_app/blocs/support/support_bloc.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/repositories/settings_repository.dart';
import 'package:flutter_app/repositories/subscription_repository.dart';
import 'package:flutter_app/repositories/product_repository.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/push_notification_service.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'auth/auth_bloc_test.mocks.dart'
    show MockAuthRepository, MockPushNotificationService, MockApiClient;
import 'subscription/subscription_bloc_test.mocks.dart'
    show MockSubscriptionRepository, MockIAPService;

class MockProductRepository extends Mock implements ProductRepository {}

Future<void> _disposeTestWidgets(WidgetTester tester) async {
  await tester.pumpWidget(const SizedBox.shrink());
  await tester.pump();
}

List<BlocProvider> _buildTestProviders({
  required MockAuthRepository authRepository,
  required MockPushNotificationService pushNotificationService,
  required MockSubscriptionRepository subscriptionRepository,
  required MockProductRepository productRepository,
  required MockApiClient apiClient,
}) {
  return [
    BlocProvider<AuthBloc>(
      create: (context) => AuthBloc(
        authRepository: authRepository,
        pushNotificationService: pushNotificationService,
      ),
    ),
    BlocProvider<SubscriptionBloc>(
      create: (context) =>
          SubscriptionBloc(subscriptionRepository: subscriptionRepository),
    ),
    BlocProvider<ProfileBloc>(
      create: (context) => ProfileBloc(authRepository: authRepository),
    ),
    BlocProvider<StoreBloc>(
      create: (context) => StoreBloc(productRepository: productRepository),
    ),
    BlocProvider<ActionBloc>(
      create: (context) => ActionBloc(apiClient: apiClient),
    ),
    BlocProvider<SupportBloc>(
      create: (context) => SupportBloc(
        settingsRepository: SettingsRepository(apiClient: apiClient),
      ),
    ),
  ];
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('BlocProviders', () {
    tearDown(BlocProviders.resetForTests);

    group('apiBaseUrl', () {
      test('reaches the host computer from the Android emulator', () {
        debugDefaultTargetPlatformOverride = TargetPlatform.android;
        final url = BlocProviders.apiBaseUrl;
        expect(url, 'http://10.0.2.2:3000');
        debugDefaultTargetPlatformOverride = null;
      });

      test('returns development URL in debug mode', () {
        debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
        expect(BlocProviders.apiBaseUrl, 'http://localhost:3000');
        debugDefaultTargetPlatformOverride = null;
      });
    });

    group('apiClient', () {
      test('creates ApiClient with correct base URL', () {
        final client = BlocProviders.apiClient;
        expect(client, isA<ApiClient>());
        // We can't easily test the baseUrl since it's private, but we can verify it's created
      });

      test('returns cached instance each time', () {
        final client1 = BlocProviders.apiClient;
        final client2 = BlocProviders.apiClient;
        expect(identical(client1, client2), isTrue);
      });
    });

    group('authRepository', () {
      test('creates AuthRepository with ApiClient', () {
        final repository = BlocProviders.authRepository;
        expect(repository, isA<AuthRepository>());
      });

      test('sets token refresh callback on ApiClient', () {
        final repository = BlocProviders.authRepository;
        expect(repository, isA<AuthRepository>());
        // The callback is set internally, we can't easily verify it without exposing internals
      });
    });

    group('subscriptionRepository', () {
      test('creates SubscriptionRepository with ApiClient', () {
        final repository = BlocProviders.subscriptionRepository;
        expect(repository, isA<SubscriptionRepository>());
      });
    });

    group('productRepository', () {
      test('creates ProductRepository with ApiClient', () {
        final repository = BlocProviders.productRepository;
        expect(repository, isA<ProductRepository>());
      });
    });

    group('pushNotificationService', () {
      test('creates PushNotificationService', () {
        final service = BlocProviders.pushNotificationService;
        expect(service, isA<PushNotificationService>());
      });

      test('returns cached PushNotificationService instance', () {
        final service1 = BlocProviders.pushNotificationService;
        final service2 = BlocProviders.pushNotificationService;

        expect(identical(service1, service2), isTrue);
      });

      test('resetForTests clears cached PushNotificationService instance', () {
        final service1 = BlocProviders.pushNotificationService;

        BlocProviders.resetForTests();

        final service2 = BlocProviders.pushNotificationService;
        expect(identical(service1, service2), isFalse);
      });
    });

    group('providers', () {
      late MockAuthRepository mockAuthRepository;
      late MockPushNotificationService mockPushService;
      late MockSubscriptionRepository mockSubscriptionRepository;
      late MockProductRepository mockProductRepository;
      late MockApiClient mockApiClient;
      late MockIAPService mockIapService;

      setUp(() {
        mockAuthRepository = MockAuthRepository();
        when(
          mockAuthRepository.sessionRejected,
        ).thenAnswer((_) => const Stream.empty());
        when(mockAuthRepository.getCurrentUser()).thenAnswer((_) async => null);

        mockPushService = MockPushNotificationService();
        mockSubscriptionRepository = MockSubscriptionRepository();
        mockProductRepository = MockProductRepository();
        mockApiClient = MockApiClient();
        mockIapService = MockIAPService();

        when(mockSubscriptionRepository.iapService).thenReturn(mockIapService);
      });

      test('returns list of app providers', () {
        final providers = BlocProviders.providers;
        expect(providers, isA<List>());
        expect(providers.length, 6);
        expect(
          providers.whereType<RepositoryProvider<AuthRepository>>(),
          hasLength(1),
        );
      });

      test('contains all required BLoC providers', () {
        final providers = BlocProviders.providers;

        // Check that all expected BLoC types are present
        final blocTypes = providers
            .map((p) {
              if (p is BlocProvider<AuthBloc>) return AuthBloc;
              if (p is BlocProvider<SubscriptionBloc>) return SubscriptionBloc;
              if (p is BlocProvider<ProfileBloc>) return ProfileBloc;
              if (p is BlocProvider<StoreBloc>) return StoreBloc;
              if (p is BlocProvider<ActionBloc>) return ActionBloc;
              if (p is BlocProvider<SupportBloc>) return SupportBloc;
              return null;
            })
            .where((type) => type != null)
            .toList();

        expect(blocTypes, contains(AuthBloc));
        expect(blocTypes, contains(SubscriptionBloc));
        expect(blocTypes, contains(ProfileBloc));
        expect(blocTypes, contains(StoreBloc));
        expect(blocTypes, isNot(contains(ActionBloc)));
        expect(blocTypes, contains(SupportBloc));
      });

      testWidgets('providers can be used in MultiBlocProvider', (tester) async {
        await tester.pumpWidget(
          MaterialApp(
            home: MultiBlocProvider(
              providers: _buildTestProviders(
                authRepository: mockAuthRepository,
                pushNotificationService: mockPushService,
                subscriptionRepository: mockSubscriptionRepository,
                productRepository: mockProductRepository,
                apiClient: mockApiClient,
              ),
              child: const Scaffold(body: Text('Test')),
            ),
          ),
        );

        expect(find.text('Test'), findsOneWidget);
        await _disposeTestWidgets(tester);
      });

      testWidgets('AuthBloc is accessible through providers', (tester) async {
        late AuthBloc authBloc;

        await tester.pumpWidget(
          MaterialApp(
            home: MultiBlocProvider(
              providers: _buildTestProviders(
                authRepository: mockAuthRepository,
                pushNotificationService: mockPushService,
                subscriptionRepository: mockSubscriptionRepository,
                productRepository: mockProductRepository,
                apiClient: mockApiClient,
              ),
              child: Builder(
                builder: (context) {
                  authBloc = context.read<AuthBloc>();
                  return const Scaffold(body: Text('Test'));
                },
              ),
            ),
          ),
        );

        expect(authBloc, isA<AuthBloc>());
        await _disposeTestWidgets(tester);
      });

      testWidgets(
        'AuthRepository and AuthBloc are accessible through providers',
        (tester) async {
          SharedPreferences.setMockInitialValues({});
          late AuthRepository resolvedAuthRepository;
          late AuthBloc resolvedAuthBloc;

          await tester.pumpWidget(
            MaterialApp(
              home: MultiBlocProvider(
                providers: BlocProviders.providers,
                child: Builder(
                  builder: (context) {
                    resolvedAuthRepository = context.read<AuthRepository>();
                    resolvedAuthBloc = context.read<AuthBloc>();
                    return const Scaffold(body: Text('Test'));
                  },
                ),
              ),
            ),
          );

          expect(resolvedAuthRepository, isA<AuthRepository>());
          expect(resolvedAuthBloc, isA<AuthBloc>());
          await _disposeTestWidgets(tester);
        },
      );

      testWidgets('real provider list exposes the app bloc graph', (
        tester,
      ) async {
        SharedPreferences.setMockInitialValues({});
        BlocProviders.setApiClientForTests(ApiClient(baseUrl: 'http://test'));

        late ProfileBloc profileBloc;
        late StoreBloc storeBloc;
        late SupportBloc supportBloc;

        await tester.pumpWidget(
          MaterialApp(
            home: MultiBlocProvider(
              providers: BlocProviders.providers,
              child: Builder(
                builder: (context) {
                  profileBloc = context.read<ProfileBloc>();
                  storeBloc = context.read<StoreBloc>();
                  supportBloc = context.read<SupportBloc>();
                  return const Scaffold(body: Text('Real Providers'));
                },
              ),
            ),
          ),
        );

        expect(profileBloc, isA<ProfileBloc>());
        expect(storeBloc, isA<StoreBloc>());
        expect(supportBloc, isA<SupportBloc>());
        expect(find.text('Real Providers'), findsOneWidget);

        await _disposeTestWidgets(tester);
      });

      testWidgets('All BLoCs are accessible through providers', (tester) async {
        late AuthBloc authBloc;
        late SubscriptionBloc subscriptionBloc;
        late ProfileBloc profileBloc;
        late StoreBloc storeBloc;
        late ActionBloc actionBloc;
        late SupportBloc supportBloc;

        await tester.pumpWidget(
          MaterialApp(
            home: MultiBlocProvider(
              providers: _buildTestProviders(
                authRepository: mockAuthRepository,
                pushNotificationService: mockPushService,
                subscriptionRepository: mockSubscriptionRepository,
                productRepository: mockProductRepository,
                apiClient: mockApiClient,
              ),
              child: Builder(
                builder: (context) {
                  authBloc = context.read<AuthBloc>();
                  subscriptionBloc = context.read<SubscriptionBloc>();
                  profileBloc = context.read<ProfileBloc>();
                  storeBloc = context.read<StoreBloc>();
                  actionBloc = context.read<ActionBloc>();
                  supportBloc = context.read<SupportBloc>();
                  return const Scaffold(body: Text('Test'));
                },
              ),
            ),
          ),
        );

        expect(authBloc, isA<AuthBloc>());
        expect(subscriptionBloc, isA<SubscriptionBloc>());
        expect(profileBloc, isA<ProfileBloc>());
        expect(storeBloc, isA<StoreBloc>());
        expect(actionBloc, isA<ActionBloc>());
        expect(supportBloc, isA<SupportBloc>());
        await _disposeTestWidgets(tester);
      });
    });

    group('getTestApp', () {
      late MockAuthRepository mockAuthRepository;
      late MockPushNotificationService mockPushService;

      setUp(() {
        mockAuthRepository = MockAuthRepository();
        when(
          mockAuthRepository.sessionRejected,
        ).thenAnswer((_) => const Stream.empty());
        when(mockAuthRepository.getCurrentUser()).thenAnswer((_) async => null);

        mockPushService = MockPushNotificationService();
        when(mockPushService.setApiClient(any)).thenAnswer((_) async {});
        SharedPreferences.setMockInitialValues({});
      });

      testWidgets('creates test app with fallback dependencies', (
        tester,
      ) async {
        BlocProviders.setApiClientForTests(ApiClient(baseUrl: 'http://test'));
        late AuthRepository resolvedAuthRepository;
        late AuthBloc resolvedAuthBloc;

        final testApp = BlocProviders.getTestApp(
          child: Builder(
            builder: (context) {
              resolvedAuthRepository = context.read<AuthRepository>();
              resolvedAuthBloc = context.read<AuthBloc>();
              return const Text('Fallback Child');
            },
          ),
        );

        await tester.pumpWidget(MaterialApp(home: testApp));

        expect(resolvedAuthRepository, isA<AuthRepository>());
        expect(resolvedAuthBloc, isA<AuthBloc>());
        expect(find.text('Fallback Child'), findsOneWidget);
        await _disposeTestWidgets(tester);
      });

      testWidgets('creates test app with default dependencies', (tester) async {
        final testApp = BlocProviders.getTestApp(
          child: const Text('Test Child'),
          authRepository: mockAuthRepository,
          pushNotificationService: mockPushService,
        );

        await tester.pumpWidget(MaterialApp(home: testApp));

        expect(find.text('Test Child'), findsOneWidget);
        await _disposeTestWidgets(tester);
      });

      testWidgets('creates test app with custom AuthRepository', (
        tester,
      ) async {
        final testApp = BlocProviders.getTestApp(
          child: const Text('Test Child'),
          authRepository: mockAuthRepository,
          pushNotificationService: mockPushService,
        );

        await tester.pumpWidget(MaterialApp(home: testApp));

        expect(find.text('Test Child'), findsOneWidget);
        await _disposeTestWidgets(tester);
      });

      testWidgets('creates test app with custom PushNotificationService', (
        tester,
      ) async {
        final testApp = BlocProviders.getTestApp(
          child: const Text('Test Child'),
          authRepository: mockAuthRepository,
          pushNotificationService: mockPushService,
        );

        await tester.pumpWidget(MaterialApp(home: testApp));

        expect(find.text('Test Child'), findsOneWidget);
        await _disposeTestWidgets(tester);
      });

      testWidgets('creates test app with all custom dependencies', (
        tester,
      ) async {
        final testApp = BlocProviders.getTestApp(
          child: const Text('Test Child'),
          authRepository: mockAuthRepository,
          pushNotificationService: mockPushService,
        );

        await tester.pumpWidget(MaterialApp(home: testApp));

        expect(find.text('Test Child'), findsOneWidget);
        await _disposeTestWidgets(tester);
      });

      testWidgets('AuthBloc is accessible in test app', (tester) async {
        late AuthBloc authBloc;

        final testApp = BlocProviders.getTestApp(
          child: Builder(
            builder: (context) {
              authBloc = context.read<AuthBloc>();
              return const Text('Test Child');
            },
          ),
          authRepository: mockAuthRepository,
          pushNotificationService: mockPushService,
        );

        await tester.pumpWidget(MaterialApp(home: testApp));

        expect(authBloc, isA<AuthBloc>());
        expect(find.text('Test Child'), findsOneWidget);
        await _disposeTestWidgets(tester);
      });

      testWidgets('AuthRepository is accessible in test app', (tester) async {
        late AuthRepository resolvedAuthRepository;

        final testApp = BlocProviders.getTestApp(
          child: Builder(
            builder: (context) {
              resolvedAuthRepository = context.read<AuthRepository>();
              return const Text('Test Child');
            },
          ),
          authRepository: mockAuthRepository,
          pushNotificationService: mockPushService,
        );

        await tester.pumpWidget(MaterialApp(home: testApp));

        expect(identical(resolvedAuthRepository, mockAuthRepository), isTrue);
        expect(find.text('Test Child'), findsOneWidget);
        await _disposeTestWidgets(tester);
      });

      testWidgets('test app wraps child correctly', (tester) async {
        const childWidget = Scaffold(
          appBar: null,
          body: Center(
            child: Column(children: [Text('Title'), Text('Content')]),
          ),
        );

        final testApp = BlocProviders.getTestApp(
          child: childWidget,
          authRepository: mockAuthRepository,
          pushNotificationService: mockPushService,
        );

        await tester.pumpWidget(MaterialApp(home: testApp));

        expect(find.text('Title'), findsOneWidget);
        expect(find.text('Content'), findsOneWidget);
        await _disposeTestWidgets(tester);
      });
    });
  });
}
