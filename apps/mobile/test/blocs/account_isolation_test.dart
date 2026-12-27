// Slow answers and overlapping actions, with the real repositories. Data of an
// account must be gone after a sign-out, whatever was still on its way.
import 'package:flutter/foundation.dart';
import 'package:flutter_app/blocs/profile/profile_bloc.dart';
import 'package:flutter_app/blocs/profile/profile_event.dart';
import 'package:flutter_app/blocs/profile/profile_state.dart';
import 'package:flutter_app/blocs/store/store_bloc.dart';
import 'package:flutter_app/blocs/store/store_event.dart';
import 'package:flutter_app/blocs/store/store_state.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_event.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/repositories/product_repository.dart';
import 'package:flutter_app/repositories/subscription_repository.dart';
import 'package:flutter_test/flutter_test.dart';

import '../support/fake_api.dart';
import '../support/session.dart';

const _subscriptions = 'GET /api/subscriptions/user-subscriptions';
const _addCard = 'POST /api/payments/add-payment-method';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late FakeApi api;

  setUp(() {
    // A platform without an app store, whose plugins are missing in tests.
    debugDefaultTargetPlatformOverride = TargetPlatform.linux;
    api = FakeApi({
      ...accountAnswers(),
      'POST /api/subscriptions/cancel-subscription': testSubscriptionJson,
      _addCard: testCardJson('c2'),
      'PUT /api/settings/profile': testUserJson,
    });
  });
  tearDown(() => debugDefaultTargetPlatformOverride = null);

  group('SubscriptionBloc', () {
    late SubscriptionBloc bloc;

    setUp(() async {
      bloc = SubscriptionBloc(
        subscriptionRepository: SubscriptionRepository(apiClient: api.client),
      );
      bloc.add(const LoadUserSubscriptionDataEvent(userId: 'u1'));
      await settle();
      expect(bloc.state, isA<SubscriptionLoaded>());
    });
    tearDown(() => bloc.close());

    test(
      'a successful sync clears an earlier subscription load error',
      () async {
        final response = api.answers.remove(_subscriptions);
        bloc.add(
          const LoadUserSubscriptionDataEvent(userId: 'u1', silent: true),
        );
        await settle();
        expect(
          (bloc.state as SubscriptionLoaded).errors,
          contains(SubscriptionResource.subscriptions),
        );

        api.answers[_subscriptions] = response;
        bloc.add(const SyncSubscriptionsEvent());
        await settle();
        final state = bloc.state as SubscriptionLoaded;
        expect(
          state.errors,
          isNot(contains(SubscriptionResource.subscriptions)),
        );
        expect(state.subscriptions, hasLength(1));
      },
    );

    final actions = <String, (String, SubscriptionEvent)>{
      'canceling': (
        'POST /api/subscriptions/cancel-subscription',
        const CancelSubscriptionEvent(subscriptionId: 's1'),
      ),
      'adding a card': (
        _addCard,
        const AddPaymentMethodEvent(
          userId: 'u1',
          paymentMethodId: 'pm',
          isDefault: false,
        ),
      ),
      'refreshing': (
        _subscriptions,
        const LoadUserSubscriptionDataEvent(userId: 'u1', silent: true),
      ),
      'restoring': (
        _subscriptions,
        const LoadUserSubscriptionDataEvent(userId: 'u1'),
      ),
    };
    for (final MapEntry(key: name, value: (request, event))
        in actions.entries) {
      test('$name that ends after the sign-out shows nothing', () async {
        final gate = api.hold(request);
        bloc.add(event);
        await settle();
        bloc.add(const ResetSubscriptionStateEvent());
        await settle();
        gate.complete();
        await settle();

        expect(bloc.state, isA<SubscriptionInitial>());
      });
    }

    test('adding a card during a refresh keeps the subscriptions', () async {
      final refresh = api.hold(_subscriptions);
      bloc.add(const LoadUserSubscriptionDataEvent(userId: 'u1', silent: true));
      await settle();
      bloc.add(actions['adding a card']!.$2);
      await settle();

      final state = bloc.state as SubscriptionLoaded;
      expect(state.subscriptions, hasLength(1));
      expect(state.paymentMethods, hasLength(2));
      refresh.complete();
      await settle();
    });

    // Screens take the next loaded state as "the card was saved".
    test('a refresh that ends first does not look like a saved card', () async {
      final refresh = api.hold(_subscriptions);
      final saving = api.hold(_addCard);
      bloc.add(const LoadUserSubscriptionDataEvent(userId: 'u1', silent: true));
      await settle();
      bloc.add(actions['adding a card']!.$2);
      await settle();
      refresh.complete();
      await settle();
      expect(bloc.state, isA<SubscriptionPaymentLoading>());

      final requestsBefore = api.requests.length;
      saving.complete();
      await settle();
      expect(bloc.state, isA<SubscriptionLoaded>());
      // The refresh was not lost.
      expect(api.requests.skip(requestsBefore), contains(_subscriptions));
    });

    test('a failed action also makes up for a skipped refresh', () async {
      final saving = api.hold(_addCard);
      api.answers.remove(_addCard);
      bloc.add(actions['adding a card']!.$2);
      await settle();
      bloc.add(const LoadUserSubscriptionDataEvent(userId: 'u1', silent: true));
      await settle();
      final requestsBefore = api.requests.length;
      saving.complete();
      await settle();

      expect((bloc.state as SubscriptionLoaded).paymentMethods, hasLength(1));
      expect(api.requests.skip(requestsBefore), contains(_subscriptions));
    });
  });

  test('a store answer after the sign-out shows nothing', () async {
    final bloc = StoreBloc(
      productRepository: ProductRepository(apiClient: api.client),
    );
    addTearDown(bloc.close);
    for (final request in ['GET /api/users/credits', 'GET /api/products']) {
      final gate = api.hold(request);
      bloc.add(const StoreLoadRequested('u1'));
      await settle();
      bloc.add(const StoreResetRequested());
      await settle();
      gate.complete();
      await settle();

      expect(bloc.state, isA<StoreInitial>(), reason: request);
    }
  });

  test('a profile answer after the sign-out shows nothing', () async {
    await storeSession(user: User.fromJson(testUserJson));
    final bloc = ProfileBloc(
      authRepository: AuthRepository(apiClient: api.client),
    );
    addTearDown(bloc.close);
    final gate = api.hold('GET /api/users/me');
    bloc.add(const LoadUserProfileEvent(userId: 'u1'));
    await settle();
    bloc.add(const ResetProfileEvent());
    await settle();
    gate.complete();
    await settle();

    expect(bloc.state, isA<ProfileInitial>());
  });

  test('a profile change does not continue in the next account', () async {
    const emailChange = 'POST /api/settings/email/request-update';
    api.answers[emailChange] = <String, Object>{};
    await storeSession(user: User.fromJson(testUserJson));
    final gate = api.hold(emailChange);
    final update = AuthRepository(
      apiClient: api.client,
    ).updateProfile(userId: 'u1', name: 'Ann B', email: 'new@example.com');
    final refused = expectLater(update, throwsException);
    await settle();
    await storeSession(
      access: 'other',
      user: User(id: 'u2', name: 'Bob'),
    );
    gate.complete();
    await refused;

    expect(api.requests, [emailChange]);
  });
}
