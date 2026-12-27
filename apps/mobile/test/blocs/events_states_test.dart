import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/blocs/action/action_event.dart';
import 'package:flutter_app/blocs/action/action_state.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/faq/faq_event.dart';
import 'package:flutter_app/blocs/faq/faq_state.dart';
import 'package:flutter_app/blocs/profile/profile_event.dart';
import 'package:flutter_app/blocs/profile/profile_state.dart';
import 'package:flutter_app/blocs/store/store_event.dart';
import 'package:flutter_app/blocs/store/store_state.dart';
import 'package:flutter_app/blocs/subscription/subscription_event.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/blocs/support/support_event.dart';
import 'package:flutter_app/blocs/support/support_state.dart';
import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/models/product_model.dart';
import 'package:flutter_app/models/subscription_model.dart';
import 'package:flutter_app/models/user_model.dart';

void main() {
  group('Action events and states', () {
    test('TestPushNotificationEvent props and equality', () {
      const event = TestPushNotificationEvent(
        title: 'Title',
        body: 'Body',
        route: '/home',
      );
      final runtimeEvent = TestPushNotificationEvent(
        title: 'Runtime Title',
        body: 'Runtime Body',
        route: '/runtime',
      );

      expect(event.props, ['Title', 'Body', '/home']);
      expect(runtimeEvent.props, ['Runtime Title', 'Runtime Body', '/runtime']);
      expect(
        event,
        const TestPushNotificationEvent(
          title: 'Title',
          body: 'Body',
          route: '/home',
        ),
      );
    });

    test('Action state props', () {
      const success = ActionSuccess('done');
      const error = ActionError('oops');

      expect(success.props, ['done']);
      expect(error.props, ['oops']);
      expect(ActionInitial().props, isEmpty);
      expect(ActionLoading().props, isEmpty);
    });
  });

  group('Auth events and states', () {
    test('Auth event props', () {
      const login = LoginEvent(email: 'a@b.com', password: 'secret');
      const register = RegisterEvent(
        name: 'Name',
        email: 'a@b.com',
        password: 'pw',
      );
      const forgot = ForgotPasswordEvent(email: 'a@b.com');
      const confirmReset = ConfirmPasswordResetEvent(
        uid: 'uid',
        token: 'token',
        newPassword: 'password123',
      );
      const requestPhone = RequestPhoneLoginEvent(
        phoneNumber: '+123',
        turnstileToken: 'turnstile-token',
      );
      const verifyPhone = VerifyPhoneLoginEvent(
        phoneNumber: '+123',
        verificationCode: '1111',
        name: 'Name',
      );
      const registerPhone = RegisterWithPhoneEvent(
        name: 'Name',
        phoneNumber: '+123',
        turnstileToken: 'turnstile-token',
      );
      const google = LoginWithGoogleEvent(idToken: 'token');
      const apple = LoginWithAppleEvent(
        idToken: 'token',
        nonce: 'nonce',
        name: null,
      );
      const facebook = LoginWithFacebookEvent(accessToken: 'access');

      expect(login.props, ['a@b.com', 'secret']);
      expect(register.props, ['Name', 'a@b.com', 'pw']);
      expect(forgot.props, ['a@b.com']);
      expect(confirmReset.props, ['uid', 'token', 'password123']);
      expect(requestPhone.props, ['+123', 'turnstile-token']);
      expect(verifyPhone.props, ['+123', '1111', 'Name']);
      expect(registerPhone.props, ['Name', '+123', 'turnstile-token']);
      expect(google.props, ['token']);
      expect(apple.props, ['token', 'nonce', null]);
      expect(facebook.props, ['access', null]);
      expect(
        const LoginWithFacebookEvent(accessToken: 'access', nonce: 'raw').props,
        ['access', 'raw'],
      );
      expect(const CheckCurrentUserEvent().props, isEmpty);
      expect(const LogoutEvent().props, isEmpty);
      expect(RefreshCurrentUserEvent().props, isEmpty);
      expect(ClearErrorEvent().props, isEmpty);
    });

    test('Auth state props', () {
      final user = User(id: 'user-1', name: 'User One');
      final authenticated = AuthAuthenticated(user: user);
      const error = AuthError(message: 'error');
      const phone = AuthPhoneCodeSent(
        phoneNumber: '+123',
        name: 'Name',
        isRegistration: true,
      );
      const reset = AuthPasswordResetSent(email: 'a@b.com');

      expect(authenticated.props, [user]);
      expect(error.props, ['error']);
      expect(phone.props, ['+123', 'Name', true]);
      expect(reset.props, ['a@b.com']);
      expect(const AuthInitial().props, isEmpty);
      expect(const AuthLoading().props, isEmpty);
      expect(const AuthUnauthenticated().props, isEmpty);
      expect(const AuthPasswordResetComplete().props, isEmpty);
    });
  });

  group('FAQ events and states', () {
    test('FAQ event props', () {
      final load = LoadFAQsEvent();
      const search = SearchFAQsEvent('billing');
      const filter = FilterFAQsByCategoryEvent('payments');

      expect(load.props, isEmpty);
      expect(search.props, ['billing']);
      expect(filter.props, ['payments']);
    });

    test('FAQ state props', () {
      final error = FAQError('fail');
      final loading = FAQLoading();
      final initial = FAQInitial();
      const loaded = FAQLoaded(allFaqs: [], filteredFaqs: []);
      final updated = loaded.copyWith(
        searchQuery: 'billing',
        selectedCategory: 'payments',
      );

      expect(error.props, ['fail']);
      expect(loading.props, isEmpty);
      expect(initial.props, isEmpty);
      expect(loaded.props[0], isEmpty);
      expect(loaded.props[1], isEmpty);
      expect(loaded.props[2], '');
      expect(loaded.props[3], isNull);
      expect(updated.props[2], 'billing');
      expect(updated.props[3], 'payments');
    });
  });

  group('Profile events and states', () {
    test('Profile event props', () {
      const load = LoadUserProfileEvent(userId: 'user-1');
      const update = UpdateUserProfileEvent(
        userId: 'user-1',
        name: 'Name',
        email: 'a@b.com',
        bio: 'bio',
        birthdate: null,
      );
      const upload = UploadProfileImageEvent(
        userId: 'user-1',
        imageBase64: 'base64-photo',
      );
      const delete = DeleteAccountEvent(
        userId: 'user-1',
        password: 'password123',
      );

      expect(load.props, ['user-1']);
      expect(update.props, ['user-1', 'Name', 'a@b.com', 'bio', null, null]);
      expect(upload.props, ['user-1', 'base64-photo']);
      expect(delete.props, ['user-1', 'password123']);
    });

    test('Profile state props', () {
      final user = User(id: 'user-1', name: 'User One');
      final loaded = ProfileLoaded(user: user);
      final updating = ProfileUpdating(user: user);
      final uploading = ProfileImageUploading(user: user);
      const error = ProfileError(message: 'oops');

      expect(loaded.props, [user, null]);
      expect(updating.props, [user]);
      expect(uploading.props, [user]);
      expect(error.props, ['oops', false]);
      expect(const ProfileInitial().props, isEmpty);
      expect(const ProfileLoading().props, isEmpty);
      expect(const ProfileDeleting().props, isEmpty);
      expect(const ProfileDeleted(activeStoreSubscriptions: ['APPLE']).props, [
        ['APPLE'],
      ]);
    });
  });

  group('Store events and states', () {
    test('Store event props', () {
      const load = StoreLoadRequested('user-1');
      const refresh = StoreRefreshRequested('user-1');
      const purchase = StorePurchaseRequested(
        productId: 'prod-1',
        userId: 'user-1',
      );

      expect(load.props, ['user-1']);
      expect(refresh.props, ['user-1']);
      expect(purchase.props, ['prod-1', 'user-1']);
    });

    test('Store state props and copyWith', () {
      final product = Product(
        id: 'prod-1',
        name: 'Credits',
        description: 'desc',
        priceCents: 499,
        currency: 'USD',
        isConsumable: true,
        value: 10,
      );

      final loaded = StoreLoaded(
        products: [product],
        userCredits: 5,
        hasPremiumPack: false,
      );

      final updated = loaded.copyWith(userCredits: 10, hasPremiumPack: true);
      final preserved = loaded.copyWith(products: [product]);

      expect(loaded.props, [
        [product],
        5,
        false,
      ]);
      expect(updated.props, [
        [product],
        10,
        true,
      ]);
      expect(preserved.props, [
        [product],
        5,
        false,
      ]);
      expect(StoreInitial().props, isEmpty);
      expect(StoreLoading().props, isEmpty);
      expect(StoreError('bad').props, ['bad']);
    });
  });

  group('Subscription events and states', () {
    test('Subscription event props', () {
      const load = LoadUserSubscriptionDataEvent(userId: 'user-1');
      const restore = RestorePurchasesEvent(userId: 'user-1');
      const subscribe = SubscribeEvent(
        userId: 'user-1',
        planId: 'plan-1',
        paymentMethodId: 'pm-1',
        paymentMethodType: PaymentMethodType.stripe,
      );
      const cancel = CancelSubscriptionEvent(subscriptionId: 'sub-1');
      const appleCancel = HandleAppleSubscriptionCancellationEvent(
        subscriptionId: 'sub-1',
      );
      const googleCancel = HandleGoogleSubscriptionCancellationEvent(
        subscriptionId: 'sub-1',
      );
      const addPayment = AddPaymentMethodEvent(
        userId: 'user-1',
        paymentMethodId: 'pm-1',
        isDefault: true,
      );
      final runtimeAddPayment = AddPaymentMethodEvent(
        userId: 'user-1',
        paymentMethodId: 'pm-1',
      );
      const removePayment = RemovePaymentMethodEvent(paymentMethodId: 'pm-1');
      const setDefault = SetDefaultPaymentMethodEvent(paymentMethodId: 'pm-1');
      const details = GetSubscriptionDetailsEvent(subscriptionId: 'sub-1');
      final runtimeDetails = GetSubscriptionDetailsEvent(
        subscriptionId: 'sub-1',
      );

      expect(load.props, ['user-1', true, false]);
      expect(restore.props, ['user-1']);
      expect(subscribe.props, [
        'user-1',
        'plan-1',
        'pm-1',
        PaymentMethodType.stripe,
      ]);
      expect(cancel.props, ['sub-1']);
      expect(appleCancel.props, ['sub-1']);
      expect(googleCancel.props, ['sub-1']);
      expect(addPayment.props, ['user-1', 'pm-1', true]);
      expect(runtimeAddPayment.props, ['user-1', 'pm-1', false]);
      expect(removePayment.props, ['pm-1']);
      expect(setDefault.props, ['pm-1']);
      expect(details.props, ['sub-1']);
      expect(runtimeDetails.props, ['sub-1']);
      expect(InitializePaymentServicesEvent().props, isEmpty);
      expect(const SyncSubscriptionsEvent().props, [false]);
      expect(const SyncSubscriptionsEvent(silent: true).props, [true]);
      expect(ResetSubscriptionStateEvent().props, isEmpty);
      expect(
        HandleAppleSubscriptionCancellationEvent(
          subscriptionId: 'sub-runtime',
        ).props,
        ['sub-runtime'],
      );
      expect(
        HandleGoogleSubscriptionCancellationEvent(
          subscriptionId: 'sub-runtime',
        ).props,
        ['sub-runtime'],
      );
    });

    test('AddPaymentMethodWithUIEvent props', () {
      const event = AddPaymentMethodWithUIEvent(
        userId: 'user-1',
        isDefault: false,
      );

      expect(event.props, ['user-1', false, true]);
    });

    test('Subscription state props and helpers', () {
      final now = DateTime.now();
      final activeSubscription = Subscription(
        id: 'sub-1',
        userId: 'user-1',
        planId: 'plan-1',
        planName: 'Plan',
        price: 9.99,
        status: SubscriptionStatus.active,
        isEntitled: true,
        provider: 'stripe',
        currentPeriodStart: now.subtract(const Duration(days: 1)),
        currentPeriodEnd: now.add(const Duration(days: 1)),
        createdAt: now.subtract(const Duration(days: 10)),
      );
      final trialingSubscription = Subscription(
        id: 'sub-2',
        userId: 'user-1',
        planId: 'plan-2',
        planName: 'Trial',
        price: 0,
        status: SubscriptionStatus.trialing,
        isEntitled: true,
        provider: 'stripe',
        currentPeriodStart: now.subtract(const Duration(days: 1)),
        currentPeriodEnd: now.add(const Duration(days: 1)),
        createdAt: now.subtract(const Duration(days: 5)),
      );
      final pastDueSubscription = Subscription(
        id: 'sub-3',
        userId: 'user-1',
        planId: 'plan-3',
        planName: 'Past Due',
        price: 9.99,
        status: SubscriptionStatus.pastDue,
        provider: 'stripe',
        currentPeriodStart: now.subtract(const Duration(days: 1)),
        currentPeriodEnd: now.add(const Duration(days: 1)),
        createdAt: now.subtract(const Duration(days: 3)),
      );
      final scheduledCancelSubscription = Subscription(
        id: 'sub-4',
        userId: 'user-1',
        planId: 'plan-4',
        planName: 'Scheduled Cancel',
        price: 9.99,
        status: SubscriptionStatus.canceled,
        isEntitled: true,
        provider: 'stripe',
        currentPeriodStart: now.subtract(const Duration(days: 1)),
        currentPeriodEnd: now.add(const Duration(days: 1)),
        canceledAt: now,
        createdAt: now.subtract(const Duration(days: 2)),
      );

      final loaded = SubscriptionLoaded(
        subscriptions: [activeSubscription],
        lastSyncResult: [activeSubscription],
      );
      final trialingLoaded = SubscriptionLoaded(
        subscriptions: [trialingSubscription],
      );
      final pastDueLoaded = SubscriptionLoaded(
        subscriptions: [pastDueSubscription],
      );
      final scheduledCancelLoaded = SubscriptionLoaded(
        subscriptions: [scheduledCancelSubscription],
      );

      final updated = loaded.copyWith(isInitialized: true);

      expect(loaded.hasActiveSubscription, isTrue);
      expect(trialingLoaded.hasActiveSubscription, isTrue);
      expect(pastDueLoaded.hasActiveSubscription, isFalse);
      expect(scheduledCancelLoaded.hasActiveSubscription, isTrue);
      expect(pastDueSubscription.isPastDue, isTrue);
      expect(scheduledCancelSubscription.isScheduledToCancel, isTrue);
      expect(
        scheduledCancelSubscription.displayStatusText,
        'SCHEDULED TO CANCEL',
      );
      expect(loaded.hadSyncChanges, isTrue);
      expect(updated.props.contains(true), isTrue);
      expect(SubscriptionInitial().props, isEmpty);
      expect(SubscriptionLoading().props, isEmpty);
      expect(SubscriptionSubscribing().props, isEmpty);
      expect(SubscriptionCancelling().props, isEmpty);
      expect(const SubscriptionError(message: 'oops').props, ['oops', false]);
      expect(
        const SubscriptionSyncing(previousState: SubscriptionLoaded()).props,
        [const SubscriptionLoaded()],
      );
      expect(
        const SubscriptionPaymentLoading(
          previousState: SubscriptionLoaded(),
        ).props,
        [const SubscriptionLoaded()],
      );
    });
  });

  group('Support events and states', () {
    test('Support event props', () {
      const submit = SubmitSupportRequestEvent(
        title: 'Subject',
        email: 'a@b.com',
        description: 'Message',
        isBugReport: true,
      );

      expect(submit.props, ['Subject', 'a@b.com', 'Message', true]);
    });

    test('Support state props', () {
      const error = SupportError('bad');
      const submitted = SupportSubmitted('ok');

      expect(error.props, ['bad']);
      expect(submitted.props, ['ok']);
      expect(SupportInitial().props, isEmpty);
      expect(SupportSubmitting().props, isEmpty);
    });
  });
}
