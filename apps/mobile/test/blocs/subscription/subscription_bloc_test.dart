import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/annotations.dart';
import 'package:mockito/mockito.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_event.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/models/subscription_model.dart';
import 'package:flutter_app/models/subscription_plan_model.dart';
import 'package:flutter_app/repositories/subscription_repository.dart';
import 'package:flutter_app/services/iap_service.dart';
import 'package:flutter/foundation.dart';
import 'package:bloc_test/bloc_test.dart';
import 'package:in_app_purchase/in_app_purchase.dart';

import 'subscription_bloc_test.mocks.dart';

@GenerateMocks([SubscriptionRepository, IAPService])
class TestSubscriptionRepository extends MockSubscriptionRepository {
  TestSubscriptionRepository(this._iapService);

  final IAPService _iapService;

  @override
  IAPService get iapService => _iapService;
}

void main() {
  late MockSubscriptionRepository mockSubscriptionRepository;
  late MockIAPService mockIAPService;
  late Subscription subscription;
  late Subscription updatedSubscription;
  late PaymentMethod paymentMethod;
  late SubscriptionPlan plan;

  setUp(() {
    mockIAPService = MockIAPService();
    mockSubscriptionRepository = TestSubscriptionRepository(mockIAPService);

    subscription = Subscription(
      id: 'sub_1',
      userId: 'user_1',
      planId: 'plan_1',
      planName: 'Basic',
      price: 9.99,
      status: SubscriptionStatus.active,
      provider: 'STRIPE',
      currentPeriodStart: DateTime(2024, 1, 1),
      currentPeriodEnd: DateTime(2024, 2, 1),
      createdAt: DateTime(2023, 12, 1),
    );
    updatedSubscription = Subscription(
      id: 'sub_1',
      userId: 'user_1',
      planId: 'plan_1',
      planName: 'Basic',
      price: 9.99,
      status: SubscriptionStatus.canceled,
      provider: 'STRIPE',
      currentPeriodStart: DateTime(2024, 1, 1),
      currentPeriodEnd: DateTime(2024, 2, 1),
      createdAt: DateTime(2023, 12, 1),
      canceledAt: DateTime(2024, 1, 10),
    );
    paymentMethod = PaymentMethod(
      id: 'pm_1',
      userId: 'user_1',
      brand: 'visa',
      last4: '4242',
      expiryMonth: '12',
      expiryYear: '2030',
      isDefault: true,
      stripePaymentMethodId: 'stripe_pm_1',
    );
    plan = SubscriptionPlan(
      id: 'plan_1',
      name: 'Basic',
      description: 'desc',
      priceCents: 999,
      currency: 'USD',
      interval: 'month',
    );
  });

  test('initial state is SubscriptionInitial', () {
    final subscriptionBloc = SubscriptionBloc(
      subscriptionRepository: mockSubscriptionRepository,
    );
    expect(subscriptionBloc.state, const SubscriptionInitial());
    subscriptionBloc.close();
  });

  test('constructor contains IAP service lookup failures', () {
    final subscriptionBloc = SubscriptionBloc(
      subscriptionRepository: ThrowingIAPServiceRepository(),
    );

    expect(subscriptionBloc.state, const SubscriptionInitial());
    subscriptionBloc.close();
  });

  group('InitializePaymentServicesEvent', () {
    blocTest<SubscriptionBloc, SubscriptionState>(
      'does nothing when services are already initialized',
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => const SubscriptionLoaded(isInitialized: true),
      act: (bloc) => bloc.add(const InitializePaymentServicesEvent()),
      expect: () => const <SubscriptionState>[],
      verify: (_) {
        verifyNever(mockSubscriptionRepository.initializePaymentServices());
      },
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits [SubscriptionLoading, SubscriptionLoaded] when initialization is successful',
      setUp: () {
        when(
          mockSubscriptionRepository.initializePaymentServices(),
        ).thenAnswer((_) async => {});
        when(mockSubscriptionRepository.isIAPAvailable).thenReturn(true);
        when(mockSubscriptionRepository.isStripeAvailable).thenReturn(true);
        when(mockSubscriptionRepository.iapProducts).thenReturn([]);
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      act: (bloc) => bloc.add(const InitializePaymentServicesEvent()),
      expect: () => [
        const SubscriptionLoading(),
        const SubscriptionLoaded(
          isInitialized: true,
          isIAPAvailable: true,
          isStripeAvailable: true,
          iapProducts: [],
        ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits [SubscriptionLoading, SubscriptionError] when initialization fails',
      setUp: () {
        when(
          mockSubscriptionRepository.initializePaymentServices(),
        ).thenThrow(Exception('Initialization failed'));
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      act: (bloc) => bloc.add(const InitializePaymentServicesEvent()),
      expect: () => [
        const SubscriptionLoading(),
        isA<SubscriptionError>().having(
          (e) => e.message,
          'message',
          'Initialization failed',
        ),
      ],
    );
  });

  group('ResetSubscriptionStateEvent', () {
    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits [SubscriptionInitial] and resets IAP state',
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => const SubscriptionLoaded(isInitialized: true),
      act: (bloc) => bloc.add(const ResetSubscriptionStateEvent()),
      expect: () => [const SubscriptionInitial()],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'still resets bloc state when IAP reset fails',
      setUp: () {
        when(mockIAPService.reset()).thenThrow(Exception('reset failed'));
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => const SubscriptionLoaded(isInitialized: true),
      act: (bloc) => bloc.add(const ResetSubscriptionStateEvent()),
      expect: () => [const SubscriptionInitial()],
    );
  });

  group('LoadUserSubscriptionDataEvent', () {
    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits loading then loaded with data',
      setUp: () {
        when(
          mockSubscriptionRepository.initializePaymentServices(),
        ).thenAnswer((_) async {});
        when(
          mockSubscriptionRepository.loadUserSubscriptionData(
            shouldSync: anyNamed('shouldSync'),
            onProgress: anyNamed('onProgress'),
          ),
        ).thenAnswer(
          (_) async => UserSubscriptionData(
            subscriptions: [subscription],
            paymentMethods: [paymentMethod],
            plans: [plan],
            syncResult: const <Subscription>[],
          ),
        );
        when(mockSubscriptionRepository.isIAPAvailable).thenReturn(true);
        when(mockSubscriptionRepository.isStripeAvailable).thenReturn(false);
        when(mockSubscriptionRepository.iapProducts).thenReturn(const []);
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      act: (bloc) =>
          bloc.add(const LoadUserSubscriptionDataEvent(userId: 'user_1')),
      expect: () => [
        const SubscriptionLoading(),
        isA<SubscriptionLoaded>()
            .having((s) => s.subscriptions.length, 'subscriptions', 1)
            .having((s) => s.paymentMethods.length, 'paymentMethods', 1)
            .having((s) => s.plans.length, 'plans', 1)
            .having((s) => s.isInitialized, 'isInitialized', true)
            .having((s) => s.isIAPAvailable, 'isIAPAvailable', true)
            .having((s) => s.isStripeAvailable, 'isStripeAvailable', false),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'keeps sync changes from loaded user data',
      setUp: () {
        when(
          mockSubscriptionRepository.initializePaymentServices(),
        ).thenAnswer((_) async {});
        when(
          mockSubscriptionRepository.loadUserSubscriptionData(
            shouldSync: anyNamed('shouldSync'),
            onProgress: anyNamed('onProgress'),
          ),
        ).thenAnswer(
          (_) async => UserSubscriptionData(
            subscriptions: [subscription],
            paymentMethods: [paymentMethod],
            plans: [plan],
            syncResult: [updatedSubscription],
          ),
        );
        when(mockSubscriptionRepository.isIAPAvailable).thenReturn(true);
        when(mockSubscriptionRepository.isStripeAvailable).thenReturn(false);
        when(mockSubscriptionRepository.iapProducts).thenReturn(const []);
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      act: (bloc) =>
          bloc.add(const LoadUserSubscriptionDataEvent(userId: 'user_1')),
      expect: () => [
        const SubscriptionLoading(),
        isA<SubscriptionLoaded>()
            .having((s) => s.hadSyncChanges, 'hadSyncChanges', true)
            .having((s) => s.lastSyncResult, 'lastSyncResult', [
              updatedSubscription,
            ]),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits error when user data loading fails',
      setUp: () {
        when(
          mockSubscriptionRepository.initializePaymentServices(),
        ).thenAnswer((_) async {});
        when(
          mockSubscriptionRepository.loadUserSubscriptionData(
            shouldSync: anyNamed('shouldSync'),
            onProgress: anyNamed('onProgress'),
          ),
        ).thenThrow(Exception('load failed'));
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      act: (bloc) =>
          bloc.add(const LoadUserSubscriptionDataEvent(userId: 'user_1')),
      expect: () => [
        const SubscriptionLoading(),
        isA<SubscriptionError>().having(
          (s) => s.message,
          'message',
          contains('load failed'),
        ),
      ],
    );
  });

  group('SyncSubscriptionsEvent', () {
    late Function subscriptionsUpdated;

    blocTest<SubscriptionBloc, SubscriptionState>(
      'ignores store updates while nobody is signed in',
      setUp: () {
        when(mockIAPService.setOnSubscriptionsUpdatedCallback(any)).thenAnswer((
          invocation,
        ) {
          subscriptionsUpdated =
              invocation.positionalArguments.single as Function;
        });
        when(
          mockSubscriptionRepository.syncSubscriptions(),
        ).thenAnswer((_) async => [subscription]);
        when(mockSubscriptionRepository.isIAPAvailable).thenReturn(false);
        when(mockSubscriptionRepository.isStripeAvailable).thenReturn(true);
        when(mockSubscriptionRepository.iapProducts).thenReturn(const []);
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      act: (_) => subscriptionsUpdated(),
      expect: () => const <SubscriptionState>[],
      verify: (_) =>
          verifyNever(mockSubscriptionRepository.syncSubscriptions()),
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'keeps showing nothing of an account that signs out while loading',
      setUp: () {
        when(
          mockSubscriptionRepository.loadUserSubscriptionData(
            shouldSync: anyNamed('shouldSync'),
            onProgress: anyNamed('onProgress'),
          ),
        ).thenAnswer((_) async {
          await Future<void>.delayed(const Duration(milliseconds: 20));
          return UserSubscriptionData(
            subscriptions: [subscription],
            paymentMethods: [paymentMethod],
            plans: [plan],
            syncResult: [subscription],
          );
        });
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      act: (bloc) async {
        bloc.add(const LoadUserSubscriptionDataEvent(userId: 'user_1'));
        await Future<void>.delayed(const Duration(milliseconds: 5));
        bloc.add(const ResetSubscriptionStateEvent());
      },
      wait: const Duration(milliseconds: 50),
      expect: () => const [SubscriptionLoading(), SubscriptionInitial()],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits syncing then loaded with updated subscriptions',
      setUp: () {
        when(
          mockSubscriptionRepository.syncSubscriptions(),
        ).thenAnswer((_) async => [updatedSubscription]);
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionLoaded(
        subscriptions: [subscription],
        paymentMethods: [paymentMethod],
        plans: [plan],
        isInitialized: true,
      ),
      act: (bloc) => bloc.add(const SyncSubscriptionsEvent()),
      expect: () => [
        isA<SubscriptionSyncing>(),
        isA<SubscriptionLoaded>()
            .having(
              (s) => s.subscriptions.first.status,
              'status',
              SubscriptionStatus.canceled,
            )
            .having((s) => s.lastSyncResult.length, 'lastSyncResult', 1),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits error when syncing from loaded state fails',
      setUp: () {
        when(
          mockSubscriptionRepository.syncSubscriptions(),
        ).thenThrow(Exception('sync failed'));
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionLoaded(
        subscriptions: [subscription],
        paymentMethods: [paymentMethod],
        plans: [plan],
        isInitialized: true,
      ),
      act: (bloc) => bloc.add(const SyncSubscriptionsEvent()),
      expect: () => [
        isA<SubscriptionSyncing>(),
        isA<SubscriptionError>().having(
          (s) => s.message,
          'message',
          contains('sync failed'),
        ),
        isA<SubscriptionLoaded>(),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'keeps the existing subscriptions without a notification on background failure',
      setUp: () {
        when(
          mockSubscriptionRepository.syncSubscriptions(),
        ).thenThrow(Exception('provider temporarily unavailable'));
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionLoaded(
        subscriptions: [subscription],
        paymentMethods: [paymentMethod],
        plans: [plan],
        isInitialized: true,
      ),
      act: (bloc) => bloc.add(const SyncSubscriptionsEvent(silent: true)),
      expect: () => [isA<SubscriptionSyncing>(), isA<SubscriptionLoaded>()],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'uses previous state while already syncing',
      setUp: () {
        when(
          mockSubscriptionRepository.syncSubscriptions(),
        ).thenAnswer((_) async => [updatedSubscription]);
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionSyncing(
        previousState: SubscriptionLoaded(
          subscriptions: [subscription],
          paymentMethods: [paymentMethod],
          plans: [plan],
          isInitialized: true,
        ),
      ),
      act: (bloc) => bloc.add(const SyncSubscriptionsEvent()),
      expect: () => [
        isA<SubscriptionLoaded>().having(
          (s) => s.subscriptions.first.status,
          'status',
          SubscriptionStatus.canceled,
        ),
      ],
    );
  });

  group('RestorePurchasesEvent', () {
    blocTest<SubscriptionBloc, SubscriptionState>(
      'restores purchases then reloads the last known user data',
      setUp: () {
        when(
          mockSubscriptionRepository.restorePurchases('user_1'),
        ).thenAnswer((_) async {});
        when(
          mockSubscriptionRepository.loadUserSubscriptionData(
            shouldSync: false,
            onProgress: anyNamed('onProgress'),
          ),
        ).thenAnswer(
          (_) async => UserSubscriptionData(
            subscriptions: [subscription],
            paymentMethods: [paymentMethod],
            plans: [plan],
            syncResult: [subscription],
          ),
        );
        when(mockSubscriptionRepository.isIAPAvailable).thenReturn(true);
        when(mockSubscriptionRepository.isStripeAvailable).thenReturn(false);
        when(mockSubscriptionRepository.iapProducts).thenReturn(const []);
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      act: (bloc) => bloc.add(const RestorePurchasesEvent(userId: 'user_1')),
      expect: () => [
        const SubscriptionLoading(),
        isA<SubscriptionLoaded>()
            .having((s) => s.subscriptions, 'subscriptions', [subscription])
            .having((s) => s.lastSyncResult, 'lastSyncResult', [subscription]),
      ],
      verify: (_) {
        verify(mockSubscriptionRepository.restorePurchases('user_1')).called(1);
        verify(
          mockSubscriptionRepository.loadUserSubscriptionData(
            shouldSync: false,
            onProgress: anyNamed('onProgress'),
          ),
        ).called(1);
      },
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits error when restore purchases fails',
      setUp: () {
        when(
          mockSubscriptionRepository.restorePurchases('user_1'),
        ).thenThrow(Exception('restore failed'));
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      act: (bloc) => bloc.add(const RestorePurchasesEvent(userId: 'user_1')),
      expect: () => [
        isA<SubscriptionError>().having(
          (s) => s.message,
          'message',
          contains('restore failed'),
        ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits error when restored purchases cannot reload known user data',
      setUp: () {
        when(
          mockSubscriptionRepository.restorePurchases('user_1'),
        ).thenAnswer((_) async {});
        when(
          mockSubscriptionRepository.loadUserSubscriptionData(
            shouldSync: false,
            onProgress: anyNamed('onProgress'),
          ),
        ).thenThrow(Exception('reload failed'));
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      act: (bloc) => bloc.add(const RestorePurchasesEvent(userId: 'user_1')),
      expect: () => [
        const SubscriptionLoading(),
        isA<SubscriptionError>().having(
          (s) => s.message,
          'message',
          contains('reload failed'),
        ),
      ],
    );
  });

  group('SubscribeEvent', () {
    blocTest<SubscriptionBloc, SubscriptionState>(
      'loads data after Stripe subscription',
      setUp: () {
        when(
          mockSubscriptionRepository.createSubscription(
            userId: anyNamed('userId'),
            planId: anyNamed('planId'),
            paymentMethodId: anyNamed('paymentMethodId'),
            paymentMethodType: anyNamed('paymentMethodType'),
          ),
        ).thenAnswer((_) async => updatedSubscription);
        when(
          mockSubscriptionRepository.loadUserSubscriptionData(
            shouldSync: anyNamed('shouldSync'),
            onProgress: anyNamed('onProgress'),
          ),
        ).thenAnswer(
          (_) async => UserSubscriptionData(
            subscriptions: [updatedSubscription],
            paymentMethods: [paymentMethod],
            plans: [plan],
            syncResult: const <Subscription>[],
          ),
        );
        when(mockSubscriptionRepository.isIAPAvailable).thenReturn(false);
        when(mockSubscriptionRepository.isStripeAvailable).thenReturn(true);
        when(mockSubscriptionRepository.iapProducts).thenReturn(const []);
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => const SubscriptionLoaded(isInitialized: true),
      act: (bloc) => bloc.add(
        const SubscribeEvent(
          userId: 'user_1',
          planId: 'plan_1',
          paymentMethodId: 'pm_1',
          paymentMethodType: PaymentMethodType.stripe,
        ),
      ),
      expect: () => [
        isA<SubscriptionSubscribing>(),
        const SubscriptionLoading(),
        isA<SubscriptionLoaded>().having(
          (s) => s.subscriptions.first.status,
          'status',
          SubscriptionStatus.canceled,
        ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'reloads data without extra sync after IAP subscription',
      setUp: () {
        when(
          mockSubscriptionRepository.createSubscription(
            userId: anyNamed('userId'),
            planId: anyNamed('planId'),
            paymentMethodId: anyNamed('paymentMethodId'),
            paymentMethodType: anyNamed('paymentMethodType'),
          ),
        ).thenAnswer((_) async => updatedSubscription);
        when(
          mockSubscriptionRepository.loadUserSubscriptionData(
            shouldSync: anyNamed('shouldSync'),
            onProgress: anyNamed('onProgress'),
          ),
        ).thenAnswer(
          (_) async => UserSubscriptionData(
            subscriptions: [updatedSubscription],
            paymentMethods: [paymentMethod],
            plans: [plan],
            syncResult: const <Subscription>[],
          ),
        );
        when(mockSubscriptionRepository.isIAPAvailable).thenReturn(true);
        when(mockSubscriptionRepository.isStripeAvailable).thenReturn(false);
        when(mockSubscriptionRepository.iapProducts).thenReturn(const []);
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => const SubscriptionLoaded(isInitialized: true),
      act: (bloc) => bloc.add(
        const SubscribeEvent(
          userId: 'user_1',
          planId: 'plan_1',
          paymentMethodId: 'iap',
          paymentMethodType: PaymentMethodType.iap,
        ),
      ),
      expect: () => [
        isA<SubscriptionSubscribing>(),
        const SubscriptionLoading(),
        isA<SubscriptionLoaded>().having(
          (s) => s.subscriptions.first.status,
          'status',
          SubscriptionStatus.canceled,
        ),
      ],
      verify: (_) {
        verify(
          mockSubscriptionRepository.loadUserSubscriptionData(
            shouldSync: false,
            onProgress: anyNamed('onProgress'),
          ),
        ).called(1);
        verifyNever(mockSubscriptionRepository.syncSubscriptions());
      },
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'uses previous state while payment loading before subscribing',
      setUp: () {
        when(
          mockSubscriptionRepository.createSubscription(
            userId: anyNamed('userId'),
            planId: anyNamed('planId'),
            paymentMethodId: anyNamed('paymentMethodId'),
            paymentMethodType: anyNamed('paymentMethodType'),
          ),
        ).thenAnswer((_) async => updatedSubscription);
        when(
          mockSubscriptionRepository.loadUserSubscriptionData(
            shouldSync: anyNamed('shouldSync'),
            onProgress: anyNamed('onProgress'),
          ),
        ).thenAnswer(
          (_) async => UserSubscriptionData(
            subscriptions: [updatedSubscription],
            paymentMethods: [paymentMethod],
            plans: [plan],
            syncResult: const <Subscription>[],
          ),
        );
        when(mockSubscriptionRepository.isIAPAvailable).thenReturn(false);
        when(mockSubscriptionRepository.isStripeAvailable).thenReturn(true);
        when(mockSubscriptionRepository.iapProducts).thenReturn(const []);
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionPaymentLoading(
        previousState: SubscriptionLoaded(
          subscriptions: [subscription],
          paymentMethods: [paymentMethod],
          plans: [plan],
          isInitialized: true,
        ),
      ),
      act: (bloc) => bloc.add(
        const SubscribeEvent(
          userId: 'user_1',
          planId: 'plan_1',
          paymentMethodId: 'pm_1',
          paymentMethodType: PaymentMethodType.stripe,
        ),
      ),
      expect: () => [
        isA<SubscriptionSubscribing>().having(
          (s) => s.previousState,
          'previousState',
          isNotNull,
        ),
        const SubscriptionLoading(),
        isA<SubscriptionLoaded>().having(
          (s) => s.subscriptions.first.status,
          'status',
          SubscriptionStatus.canceled,
        ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits error when subscription creation fails',
      setUp: () {
        when(
          mockSubscriptionRepository.createSubscription(
            userId: anyNamed('userId'),
            planId: anyNamed('planId'),
            paymentMethodId: anyNamed('paymentMethodId'),
            paymentMethodType: anyNamed('paymentMethodType'),
          ),
        ).thenThrow(Exception('subscribe failed'));
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => const SubscriptionLoaded(isInitialized: true),
      act: (bloc) => bloc.add(
        const SubscribeEvent(
          userId: 'user_1',
          planId: 'plan_1',
          paymentMethodId: 'pm_1',
          paymentMethodType: PaymentMethodType.stripe,
        ),
      ),
      expect: () => [
        isA<SubscriptionSubscribing>(),
        isA<SubscriptionError>().having(
          (s) => s.message,
          'message',
          contains('subscribe failed'),
        ),
        isA<SubscriptionLoaded>(),
      ],
    );
  });

  group('CancelSubscriptionEvent', () {
    blocTest<SubscriptionBloc, SubscriptionState>(
      'updates subscription list after cancel',
      setUp: () {
        when(
          mockSubscriptionRepository.cancelSubscription('sub_1'),
        ).thenAnswer((_) async => updatedSubscription);
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionLoaded(
        subscriptions: [subscription],
        paymentMethods: [paymentMethod],
        plans: [plan],
        isInitialized: true,
      ),
      act: (bloc) =>
          bloc.add(const CancelSubscriptionEvent(subscriptionId: 'sub_1')),
      expect: () => [
        isA<SubscriptionCancelling>(),
        isA<SubscriptionLoaded>().having(
          (s) => s.subscriptions.first.status,
          'status',
          SubscriptionStatus.canceled,
        ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'uses previous state while already cancelling',
      setUp: () {
        when(
          mockSubscriptionRepository.cancelSubscription('sub_1'),
        ).thenAnswer((_) async => updatedSubscription);
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionCancelling(
        previousState: SubscriptionLoaded(
          subscriptions: [subscription],
          paymentMethods: [paymentMethod],
          plans: [plan],
          isInitialized: true,
        ),
      ),
      act: (bloc) =>
          bloc.add(const CancelSubscriptionEvent(subscriptionId: 'sub_1')),
      expect: () => [
        isA<SubscriptionLoaded>().having(
          (s) => s.subscriptions.first.status,
          'status',
          SubscriptionStatus.canceled,
        ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits error when cancel fails',
      setUp: () {
        when(
          mockSubscriptionRepository.cancelSubscription('sub_1'),
        ).thenThrow(Exception('cancel failed'));
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionLoaded(
        subscriptions: [subscription],
        paymentMethods: [paymentMethod],
        plans: [plan],
        isInitialized: true,
      ),
      act: (bloc) =>
          bloc.add(const CancelSubscriptionEvent(subscriptionId: 'sub_1')),
      expect: () => [
        isA<SubscriptionCancelling>(),
        isA<SubscriptionError>().having(
          (s) => s.message,
          'message',
          contains('cancel failed'),
        ),
        isA<SubscriptionLoaded>(),
      ],
    );
  });

  group('Payment method events', () {
    blocTest<SubscriptionBloc, SubscriptionState>(
      'adds payment method and clears previous default',
      setUp: () {
        when(
          mockSubscriptionRepository.addPaymentMethod(
            userId: anyNamed('userId'),
            paymentMethodId: anyNamed('paymentMethodId'),
            isDefault: anyNamed('isDefault'),
          ),
        ).thenAnswer((_) async {
          return PaymentMethod(
            id: 'pm_2',
            userId: 'user_1',
            brand: 'visa',
            last4: '1234',
            expiryMonth: '11',
            expiryYear: '2031',
            isDefault: true,
          );
        });
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionLoaded(
        subscriptions: [subscription],
        paymentMethods: [
          paymentMethod,
          PaymentMethod(
            id: 'iap_1',
            userId: 'user_1',
            brand: 'apple',
            last4: 'iap',
            expiryMonth: null,
            expiryYear: null,
            isDefault: false,
            type: PaymentMethodType.iap,
          ),
        ],
        plans: [plan],
        isInitialized: true,
      ),
      act: (bloc) => bloc.add(
        const AddPaymentMethodEvent(
          userId: 'user_1',
          paymentMethodId: 'pm_2',
          isDefault: true,
        ),
      ),
      expect: () => [
        isA<SubscriptionPaymentLoading>(),
        isA<SubscriptionLoaded>()
            .having((s) => s.paymentMethods.length, 'count', 3)
            .having(
              (s) => s.paymentMethods
                  .where((pm) => pm.userId == 'user_1' && pm.isDefault)
                  .length,
              'defaults',
              1,
            )
            .having(
              (s) => s.paymentMethods
                  .firstWhere((pm) => pm.id == 'pm_1')
                  .stripePaymentMethodId,
              'existing stripe id',
              'stripe_pm_1',
            )
            .having(
              (s) => s.paymentMethods.firstWhere((pm) => pm.id == 'iap_1').type,
              'existing IAP type',
              PaymentMethodType.iap,
            ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'adds payment method from initial state',
      setUp: () {
        when(
          mockSubscriptionRepository.addPaymentMethod(
            userId: 'user_1',
            paymentMethodId: 'pm_2',
            isDefault: false,
          ),
        ).thenAnswer((_) async {
          return PaymentMethod(
            id: 'pm_2',
            userId: 'user_1',
            brand: 'visa',
            last4: '1234',
            expiryMonth: '11',
            expiryYear: '2031',
          );
        });
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      act: (bloc) => bloc.add(
        const AddPaymentMethodEvent(
          userId: 'user_1',
          paymentMethodId: 'pm_2',
          isDefault: false,
        ),
      ),
      expect: () => [
        const SubscriptionLoading(),
        isA<SubscriptionLoaded>().having(
          (s) => s.paymentMethods.single.id,
          'payment method id',
          'pm_2',
        ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits error when adding payment method fails',
      setUp: () {
        when(
          mockSubscriptionRepository.addPaymentMethod(
            userId: anyNamed('userId'),
            paymentMethodId: anyNamed('paymentMethodId'),
            isDefault: anyNamed('isDefault'),
          ),
        ).thenThrow(Exception('add payment failed'));
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionLoaded(
        subscriptions: [subscription],
        paymentMethods: [paymentMethod],
        plans: [plan],
        isInitialized: true,
      ),
      act: (bloc) => bloc.add(
        const AddPaymentMethodEvent(
          userId: 'user_1',
          paymentMethodId: 'pm_2',
          isDefault: true,
        ),
      ),
      expect: () => [
        isA<SubscriptionPaymentLoading>(),
        isA<SubscriptionError>().having(
          (s) => s.message,
          'message',
          contains('add payment failed'),
        ),
        isA<SubscriptionLoaded>(),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'adds payment method with UI and preserves existing metadata',
      setUp: () {
        when(
          mockSubscriptionRepository.addPaymentMethodWithUI(
            userId: 'user_1',
            isDefault: true,
          ),
        ).thenAnswer((_) async {
          return PaymentMethod(
            id: 'pm_2',
            userId: 'user_1',
            brand: 'visa',
            last4: '1234',
            expiryMonth: '11',
            expiryYear: '2031',
            isDefault: true,
            stripePaymentMethodId: 'stripe_pm_2',
          );
        });
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionLoaded(
        subscriptions: [subscription],
        paymentMethods: [
          paymentMethod,
          PaymentMethod(
            id: 'iap_1',
            userId: 'user_1',
            brand: 'apple',
            last4: 'iap',
            expiryMonth: null,
            expiryYear: null,
            isDefault: false,
            type: PaymentMethodType.iap,
          ),
        ],
        plans: [plan],
        isInitialized: true,
      ),
      act: (bloc) => bloc.add(
        AddPaymentMethodWithUIEvent(userId: 'user_1', isDefault: true),
      ),
      expect: () => [
        isA<SubscriptionPaymentLoading>(),
        isA<SubscriptionLoaded>()
            .having((s) => s.paymentMethods.length, 'count', 3)
            .having(
              (s) => s.paymentMethods
                  .where((pm) => pm.userId == 'user_1' && pm.isDefault)
                  .length,
              'defaults',
              1,
            )
            .having(
              (s) => s.paymentMethods
                  .firstWhere((pm) => pm.id == 'pm_1')
                  .stripePaymentMethodId,
              'existing stripe id',
              'stripe_pm_1',
            )
            .having(
              (s) => s.paymentMethods.firstWhere((pm) => pm.id == 'iap_1').type,
              'existing IAP type',
              PaymentMethodType.iap,
            )
            .having(
              (s) => s.paymentMethods
                  .firstWhere((pm) => pm.id == 'pm_2')
                  .stripePaymentMethodId,
              'new stripe id',
              'stripe_pm_2',
            ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'adds payment method with UI from initial state',
      setUp: () {
        when(
          mockSubscriptionRepository.addPaymentMethodWithUI(
            userId: 'user_1',
            isDefault: false,
          ),
        ).thenAnswer((_) async {
          return PaymentMethod(
            id: 'pm_2',
            userId: 'user_1',
            brand: 'visa',
            last4: '1234',
            expiryMonth: '11',
            expiryYear: '2031',
          );
        });
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      act: (bloc) => bloc.add(
        AddPaymentMethodWithUIEvent(userId: 'user_1', isDefault: false),
      ),
      expect: () => [
        const SubscriptionLoading(),
        isA<SubscriptionLoaded>().having(
          (s) => s.paymentMethods.single.id,
          'payment method id',
          'pm_2',
        ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits error when adding payment method with UI fails',
      setUp: () {
        when(
          mockSubscriptionRepository.addPaymentMethodWithUI(
            userId: anyNamed('userId'),
            isDefault: anyNamed('isDefault'),
          ),
        ).thenThrow(Exception('add payment UI failed'));
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionLoaded(
        subscriptions: [subscription],
        paymentMethods: [paymentMethod],
        plans: [plan],
        isInitialized: true,
      ),
      act: (bloc) => bloc.add(
        AddPaymentMethodWithUIEvent(userId: 'user_1', isDefault: true),
      ),
      expect: () => [
        isA<SubscriptionPaymentLoading>(),
        isA<SubscriptionError>().having(
          (s) => s.message,
          'message',
          contains('add payment UI failed'),
        ),
        isA<SubscriptionLoaded>(),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'removes payment method',
      setUp: () {
        when(
          mockSubscriptionRepository.removePaymentMethod('pm_1'),
        ).thenAnswer((_) async {});
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionLoaded(
        subscriptions: [subscription],
        paymentMethods: [paymentMethod],
        plans: [plan],
        isInitialized: true,
      ),
      act: (bloc) =>
          bloc.add(const RemovePaymentMethodEvent(paymentMethodId: 'pm_1')),
      expect: () => [
        isA<SubscriptionPaymentLoading>(),
        isA<SubscriptionLoaded>().having(
          (s) => s.paymentMethods.isEmpty,
          'paymentMethods',
          true,
        ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'removes payment method from initial state',
      setUp: () {
        when(
          mockSubscriptionRepository.removePaymentMethod('pm_1'),
        ).thenAnswer((_) async {});
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      act: (bloc) =>
          bloc.add(const RemovePaymentMethodEvent(paymentMethodId: 'pm_1')),
      expect: () => [
        const SubscriptionLoading(),
        isA<SubscriptionLoaded>().having(
          (s) => s.paymentMethods,
          'paymentMethods',
          isEmpty,
        ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits error when removing payment method fails',
      setUp: () {
        when(
          mockSubscriptionRepository.removePaymentMethod('pm_1'),
        ).thenThrow(Exception('remove payment failed'));
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionLoaded(
        subscriptions: [subscription],
        paymentMethods: [paymentMethod],
        plans: [plan],
        isInitialized: true,
      ),
      act: (bloc) =>
          bloc.add(const RemovePaymentMethodEvent(paymentMethodId: 'pm_1')),
      expect: () => [
        isA<SubscriptionPaymentLoading>(),
        isA<SubscriptionError>().having(
          (s) => s.message,
          'message',
          contains('remove payment failed'),
        ),
        isA<SubscriptionLoaded>(),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'sets default payment method',
      setUp: () {
        when(
          mockSubscriptionRepository.setDefaultPaymentMethod('pm_1'),
        ).thenAnswer((_) async {});
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionLoaded(
        subscriptions: [subscription],
        paymentMethods: [
          paymentMethod,
          PaymentMethod(
            id: 'pm_2',
            userId: 'user_1',
            brand: 'mastercard',
            last4: '1111',
            expiryMonth: '01',
            expiryYear: '2032',
            isDefault: false,
            type: PaymentMethodType.iap,
          ),
        ],
        plans: [plan],
        isInitialized: true,
      ),
      act: (bloc) =>
          bloc.add(const SetDefaultPaymentMethodEvent(paymentMethodId: 'pm_1')),
      expect: () => [
        isA<SubscriptionPaymentLoading>(),
        isA<SubscriptionLoaded>()
            .having(
              (s) => s.paymentMethods
                  .firstWhere((pm) => pm.id == 'pm_1')
                  .isDefault,
              'pm_1 default',
              true,
            )
            .having(
              (s) => s.paymentMethods
                  .firstWhere((pm) => pm.id == 'pm_1')
                  .stripePaymentMethodId,
              'pm_1 stripe id',
              'stripe_pm_1',
            )
            .having(
              (s) => s.paymentMethods.firstWhere((pm) => pm.id == 'pm_2').type,
              'pm_2 type',
              PaymentMethodType.iap,
            ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits error when default payment method is missing',
      setUp: () {
        when(
          mockSubscriptionRepository.setDefaultPaymentMethod('pm_missing'),
        ).thenAnswer((_) async {});
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      act: (bloc) => bloc.add(
        const SetDefaultPaymentMethodEvent(paymentMethodId: 'pm_missing'),
      ),
      expect: () => [
        const SubscriptionLoading(),
        isA<SubscriptionError>().having(
          (s) => s.message,
          'message',
          contains('Payment method not found'),
        ),
      ],
    );
  });

  group('GetSubscriptionDetailsEvent', () {
    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits error when details lookup fails',
      setUp: () {
        when(
          mockSubscriptionRepository.getSubscriptionDetails('sub_1'),
        ).thenThrow(Exception('boom'));
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      act: (bloc) =>
          bloc.add(const GetSubscriptionDetailsEvent(subscriptionId: 'sub_1')),
      expect: () => [
        isA<SubscriptionError>().having(
          (e) => e.message,
          'message',
          contains('boom'),
        ),
      ],
    );
  });

  group('Handle subscription cancellation events', () {
    blocTest<SubscriptionBloc, SubscriptionState>(
      'routes non-Apple subscriptions to cancel flow',
      setUp: () {
        when(
          mockSubscriptionRepository.getSubscriptionDetails('sub_1'),
        ).thenAnswer((_) async => subscription);
        when(
          mockSubscriptionRepository.cancelSubscription('sub_1'),
        ).thenAnswer((_) async => updatedSubscription);
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionLoaded(
        subscriptions: [subscription],
        paymentMethods: [paymentMethod],
        plans: [plan],
        isInitialized: true,
      ),
      act: (bloc) => bloc.add(
        const HandleAppleSubscriptionCancellationEvent(subscriptionId: 'sub_1'),
      ),
      expect: () => [
        isA<SubscriptionCancelling>(),
        isA<SubscriptionLoaded>().having(
          (s) => s.subscriptions.first.status,
          'status',
          SubscriptionStatus.canceled,
        ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'routes non-Google subscriptions to cancel flow',
      setUp: () {
        when(
          mockSubscriptionRepository.getSubscriptionDetails('sub_1'),
        ).thenAnswer((_) async => subscription);
        when(
          mockSubscriptionRepository.cancelSubscription('sub_1'),
        ).thenAnswer((_) async => updatedSubscription);
      },
      build: () =>
          SubscriptionBloc(subscriptionRepository: mockSubscriptionRepository),
      seed: () => SubscriptionLoaded(
        subscriptions: [subscription],
        paymentMethods: [paymentMethod],
        plans: [plan],
        isInitialized: true,
      ),
      act: (bloc) => bloc.add(
        const HandleGoogleSubscriptionCancellationEvent(
          subscriptionId: 'sub_1',
        ),
      ),
      expect: () => [
        isA<SubscriptionCancelling>(),
        isA<SubscriptionLoaded>().having(
          (s) => s.subscriptions.first.status,
          'status',
          SubscriptionStatus.canceled,
        ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits error when Apple cancellation cannot launch',
      setUp: () {
        when(
          mockSubscriptionRepository.getSubscriptionDetails('sub_1'),
        ).thenAnswer(
          (_) async => Subscription(
            id: 'sub_1',
            userId: 'user_1',
            planId: 'plan_1',
            planName: 'Basic',
            price: 9.99,
            status: SubscriptionStatus.active,
            provider: 'APPLE',
            currentPeriodStart: DateTime(2024, 1, 1),
            currentPeriodEnd: DateTime(2024, 2, 1),
            createdAt: DateTime(2023, 12, 1),
          ),
        );
      },
      build: () => SubscriptionBloc(
        subscriptionRepository: mockSubscriptionRepository,
        urlLauncher: FakeUrlLauncher(succeeds: false),
      ),
      act: (bloc) => bloc.add(
        const HandleAppleSubscriptionCancellationEvent(subscriptionId: 'sub_1'),
      ),
      expect: () => [
        isA<SubscriptionError>().having(
          (e) => e.message,
          'message',
          contains('Could not launch'),
        ),
      ],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'launches Apple subscription management for Apple subscriptions',
      setUp: () {
        when(
          mockSubscriptionRepository.getSubscriptionDetails('sub_1'),
        ).thenAnswer(
          (_) async => Subscription(
            id: 'sub_1',
            userId: 'user_1',
            planId: 'plan_1',
            planName: 'Basic',
            price: 9.99,
            status: SubscriptionStatus.active,
            provider: 'APPLE',
            currentPeriodStart: DateTime(2024, 1, 1),
            currentPeriodEnd: DateTime(2024, 2, 1),
            createdAt: DateTime(2023, 12, 1),
          ),
        );
      },
      build: () {
        final launcher = FakeUrlLauncher();
        addTearDown(() {
          expect(launcher.launched.single.toString(), contains('apple.com'));
        });
        return SubscriptionBloc(
          subscriptionRepository: mockSubscriptionRepository,
          urlLauncher: launcher,
        );
      },
      act: (bloc) => bloc.add(
        const HandleAppleSubscriptionCancellationEvent(subscriptionId: 'sub_1'),
      ),
      expect: () => const <SubscriptionState>[],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'launches Google subscription management for Google subscriptions',
      setUp: () {
        when(
          mockSubscriptionRepository.getSubscriptionDetails('sub_1'),
        ).thenAnswer(
          (_) async => Subscription(
            id: 'sub_1',
            userId: 'user_1',
            planId: 'plan_1',
            planName: 'Basic',
            price: 9.99,
            status: SubscriptionStatus.active,
            provider: 'GOOGLE',
            currentPeriodStart: DateTime(2024, 1, 1),
            currentPeriodEnd: DateTime(2024, 2, 1),
            createdAt: DateTime(2023, 12, 1),
          ),
        );
      },
      build: () {
        final launcher = FakeUrlLauncher();
        addTearDown(() {
          expect(
            launcher.launched.single.toString(),
            contains('play.google.com'),
          );
        });
        return SubscriptionBloc(
          subscriptionRepository: mockSubscriptionRepository,
          urlLauncher: launcher,
        );
      },
      act: (bloc) => bloc.add(
        const HandleGoogleSubscriptionCancellationEvent(
          subscriptionId: 'sub_1',
        ),
      ),
      expect: () => const <SubscriptionState>[],
    );

    blocTest<SubscriptionBloc, SubscriptionState>(
      'emits error when Google cancellation cannot launch',
      setUp: () {
        when(
          mockSubscriptionRepository.getSubscriptionDetails('sub_1'),
        ).thenAnswer(
          (_) async => Subscription(
            id: 'sub_1',
            userId: 'user_1',
            planId: 'plan_1',
            planName: 'Basic',
            price: 9.99,
            status: SubscriptionStatus.active,
            provider: 'GOOGLE',
            currentPeriodStart: DateTime(2024, 1, 1),
            currentPeriodEnd: DateTime(2024, 2, 1),
            createdAt: DateTime(2023, 12, 1),
          ),
        );
      },
      build: () => SubscriptionBloc(
        subscriptionRepository: mockSubscriptionRepository,
        urlLauncher: FakeUrlLauncher(succeeds: false),
      ),
      act: (bloc) => bloc.add(
        const HandleGoogleSubscriptionCancellationEvent(
          subscriptionId: 'sub_1',
        ),
      ),
      expect: () => [
        isA<SubscriptionError>().having(
          (e) => e.message,
          'message',
          contains('Could not launch'),
        ),
      ],
    );
  });

  group('getIAPProductDetailsForPlan', () {
    test('returns null when plan has no product id', () {
      final bloc = SubscriptionBloc(
        subscriptionRepository: mockSubscriptionRepository,
      );

      final result = bloc.getIAPProductDetailsForPlan(null);

      expect(result, isNull);
      bloc.close();
    });

    test('returns null when product is missing', () {
      when(mockSubscriptionRepository.iapProducts).thenReturn(const []);
      final bloc = SubscriptionBloc(
        subscriptionRepository: mockSubscriptionRepository,
      );

      final result = bloc.getIAPProductDetailsForPlan(plan);

      expect(result, isNull);
      bloc.close();
    });

    test('returns null when plan product id has no matching IAP product', () {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      addTearDown(() {
        debugDefaultTargetPlatformOverride = null;
      });
      when(mockSubscriptionRepository.iapProducts).thenReturn(const []);
      final bloc = SubscriptionBloc(
        subscriptionRepository: mockSubscriptionRepository,
      );
      final planWithProduct = SubscriptionPlan(
        id: 'plan_monthly',
        name: 'Monthly',
        description: 'Monthly plan',
        priceCents: 999,
        currency: 'USD',
        interval: 'month',
        appleProductId: 'sub.monthly',
      );

      final result = bloc.getIAPProductDetailsForPlan(planWithProduct);

      expect(result, isNull);
      bloc.close();
    });

    test('returns matching product details for plan product id', () {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      addTearDown(() {
        debugDefaultTargetPlatformOverride = null;
      });
      final productDetails = ProductDetails(
        id: 'sub.monthly',
        title: 'Monthly',
        description: 'Monthly plan',
        price: r'$9.99',
        rawPrice: 9.99,
        currencyCode: 'USD',
      );
      when(mockSubscriptionRepository.iapProducts).thenReturn([productDetails]);
      final bloc = SubscriptionBloc(
        subscriptionRepository: mockSubscriptionRepository,
      );
      final planWithProduct = SubscriptionPlan(
        id: 'plan_monthly',
        name: 'Monthly',
        description: 'Monthly plan',
        priceCents: 999,
        currency: 'USD',
        interval: 'month',
        appleProductId: 'sub.monthly',
      );

      final result = bloc.getIAPProductDetailsForPlan(planWithProduct);

      expect(result, same(productDetails));
      bloc.close();
    });
  });

  group('UrlLauncherAdapter', () {
    test('opens links through the method channel', () async {
      TestWidgetsFlutterBinding.ensureInitialized();
      const channel = MethodChannel('plugins.flutter.io/url_launcher');
      final calls = <MethodCall>[];

      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(channel, (call) async {
            calls.add(call);
            return true;
          });
      addTearDown(() {
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(channel, null);
      });

      const adapter = UrlLauncherAdapter();
      final uri = Uri.parse('https://example.com/subscription');

      expect(await adapter.launch(uri), isTrue);
      expect(calls.map((call) => call.method), ['launch']);
      expect(calls.map((call) => (call.arguments as Map)['url']), [
        uri.toString(),
      ]);
    });
  });
}

class ThrowingIAPServiceRepository extends MockSubscriptionRepository {
  @override
  IAPService get iapService => throw Exception('iap unavailable');
}

class FakeUrlLauncher extends UrlLauncherAdapter {
  FakeUrlLauncher({this.succeeds = true});

  final bool succeeds;
  final List<Uri> launched = [];

  @override
  Future<bool> launch(Uri uri) async {
    launched.add(uri);
    return succeeds;
  }
}
