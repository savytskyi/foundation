import 'package:flutter_app/services/subscription_sync_service.dart';
import 'package:flutter_app/services/iap_service.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/profile/profile_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/blocs/store/store_bloc.dart';
import 'package:flutter_app/blocs/support/support_bloc.dart';
import 'package:flutter_app/config/app_config.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/repositories/product_repository.dart';
import 'package:flutter_app/repositories/settings_repository.dart';
import 'package:flutter_app/repositories/subscription_repository.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/call_service.dart';
import 'package:flutter_app/services/push_notification_service.dart';

class BlocProviders {
  static ApiClient? _apiClient;
  static AuthRepository? _authRepository;
  static PushNotificationService? _pushNotificationService;

  static String get apiBaseUrl => AppConfig.apiBaseUrl;

  static ApiClient get apiClient {
    _apiClient ??= ApiClient(baseUrl: apiBaseUrl);
    return _apiClient!;
  }

  static void resetForTests() {
    _apiClient?.close();
    _apiClient = null;
    _purchaseSync = null;
    _authRepository = null;
    _pushNotificationService = null;
    PushNotificationService.resetForTests();
  }

  @visibleForTesting
  static void setApiClientForTests(
    ApiClient apiClient, {
    AuthRepository? authRepository,
  }) {
    _apiClient = apiClient;
    _purchaseSync = null;
    _authRepository = authRepository;
  }

  static AuthRepository get authRepository {
    final existing = _authRepository;
    if (existing != null) return existing;

    final repository = AuthRepository(apiClient: apiClient);
    apiClient.setTokenRefreshCallback(repository.refreshSession);
    apiClient.setSessionRejectionCallback(repository.rejectSession);
    return _authRepository = repository;
  }

  static final IAPService _iapService = IAPService();
  static SubscriptionSyncService? _purchaseSync;
  static SubscriptionSyncService get purchaseSync => _purchaseSync ??=
      SubscriptionSyncService(apiClient: apiClient, iapService: _iapService);

  static SubscriptionRepository get subscriptionRepository {
    return SubscriptionRepository(
      apiClient: apiClient,
      iapService: _iapService,
      syncService: purchaseSync,
    );
  }

  static ProductRepository get productRepository {
    return ProductRepository(
      apiClient: apiClient,
      iapService: _iapService,
      syncService: purchaseSync,
    );
  }

  static SettingsRepository get settingsRepository {
    return SettingsRepository(apiClient: apiClient);
  }

  static PushNotificationService get pushNotificationService {
    _pushNotificationService ??= PushNotificationService();
    return _pushNotificationService!;
  }

  @visibleForTesting
  static void setPushNotificationServiceForTests(
    PushNotificationService pushNotificationService,
  ) {
    _pushNotificationService = pushNotificationService;
  }

  static CallService get callService {
    return CallService.instance;
  }

  static get providers => [
    RepositoryProvider<AuthRepository>(create: (context) => authRepository),
    BlocProvider<AuthBloc>(
      create: (context) => AuthBloc(
        authRepository: context.read<AuthRepository>(),
        pushNotificationService: pushNotificationService,
        callService: callService,
      )..add(const CheckCurrentUserEvent()),
    ),
    if (AppConfig.billingEnabled)
      BlocProvider<SubscriptionBloc>(
        create: (context) => SubscriptionBloc(
          subscriptionRepository: subscriptionRepository,
          iapService: _iapService,
        ),
      ),
    BlocProvider<ProfileBloc>(
      create: (context) =>
          ProfileBloc(authRepository: context.read<AuthRepository>()),
    ),
    if (AppConfig.billingEnabled)
      BlocProvider<StoreBloc>(
        create: (context) => StoreBloc(productRepository: productRepository),
      ),
    BlocProvider<SupportBloc>(
      create: (context) => SupportBloc(settingsRepository: settingsRepository),
    ),
  ];

  static Widget getTestApp({
    required Widget child,
    AuthRepository? authRepository,
    PushNotificationService? pushNotificationService,
  }) {
    final resolvedAuthRepository =
        authRepository ?? BlocProviders.authRepository;

    return RepositoryProvider<AuthRepository>.value(
      value: resolvedAuthRepository,
      child: MultiBlocProvider(
        providers: [
          BlocProvider<AuthBloc>(
            create: (context) => AuthBloc(
              authRepository: context.read<AuthRepository>(),
              pushNotificationService:
                  pushNotificationService ??
                  BlocProviders.pushNotificationService,
            )..add(const CheckCurrentUserEvent()),
          ),
          // Add other blocs here if they are needed for widget tests
        ],
        child: child,
      ),
    );
  }
}
