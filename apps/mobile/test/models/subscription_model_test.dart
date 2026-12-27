import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/subscription_model.dart';
import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/models/subscription_plan_model.dart';

void main() {
  group('SubscriptionStatus', () {
    test('has correct values', () {
      expect(SubscriptionStatus.values, [
        SubscriptionStatus.active,
        SubscriptionStatus.canceled,
        SubscriptionStatus.expired,
        SubscriptionStatus.pastDue,
        SubscriptionStatus.trialing,
        SubscriptionStatus.pending,
        SubscriptionStatus.none,
      ]);
    });
  });

  group('Subscription', () {
    final testStartDate = DateTime(2023, 1, 1);
    final testEndDate = DateTime(2023, 2, 1);
    final testCreatedDate = DateTime(2022, 12, 1);
    final testCanceledDate = DateTime(2023, 1, 15);

    group('constructor', () {
      test('creates Subscription with required fields', () {
        final subscription = Subscription(
          id: '1',
          userId: 'user1',
          planId: 'plan1',
          planName: 'Basic Plan',
          price: 9.99,
          status: SubscriptionStatus.active,
          provider: 'stripe',
          currentPeriodStart: testStartDate,
          currentPeriodEnd: testEndDate,
          createdAt: testCreatedDate,
        );

        expect(subscription.id, '1');
        expect(subscription.userId, 'user1');
        expect(subscription.planId, 'plan1');
        expect(subscription.planName, 'Basic Plan');
        expect(subscription.price, 9.99);
        expect(subscription.status, SubscriptionStatus.active);
        expect(subscription.provider, 'stripe');
        expect(subscription.currentPeriodStart, testStartDate);
        expect(subscription.currentPeriodEnd, testEndDate);
        expect(subscription.createdAt, testCreatedDate);
        expect(subscription.canceledAt, null);
        expect(subscription.paymentId, null);
        expect(subscription.paymentMethodId, null);
        expect(subscription.paymentMethod, null);
        expect(subscription.plan, null);
        expect(subscription.stripeSubscriptionId, null);
        expect(subscription.appleOriginalTransactionId, null);
        expect(subscription.googlePurchaseToken, null);
      });

      test('creates Subscription with all fields', () {
        final paymentMethod = PaymentMethod(
          id: 'pm1',
          userId: 'user1',
          brand: 'Visa',
          last4: '1234',
          expiryMonth: '12',
          expiryYear: '2025',
        );

        final plan = SubscriptionPlan(
          id: 'plan1',
          name: 'Basic Plan',
          description: 'Basic subscription',
          priceCents: 999,
          currency: 'USD',
          interval: 'month',
        );

        final subscription = Subscription(
          id: '1',
          userId: 'user1',
          planId: 'plan1',
          planName: 'Basic Plan',
          price: 9.99,
          status: SubscriptionStatus.canceled,
          provider: 'stripe',
          currentPeriodStart: testStartDate,
          currentPeriodEnd: testEndDate,
          canceledAt: testCanceledDate,
          createdAt: testCreatedDate,
          paymentId: 'pi_test123',
          paymentMethodId: 'pm_test123',
          paymentMethod: paymentMethod,
          plan: plan,
          stripeSubscriptionId: 'sub_test123',
          appleOriginalTransactionId: 'apple_123',
          googlePurchaseToken: 'google_token',
        );

        expect(subscription.canceledAt, testCanceledDate);
        expect(subscription.paymentId, 'pi_test123');
        expect(subscription.paymentMethodId, 'pm_test123');
        expect(subscription.paymentMethod, paymentMethod);
        expect(subscription.plan, plan);
        expect(subscription.stripeSubscriptionId, 'sub_test123');
        expect(subscription.appleOriginalTransactionId, 'apple_123');
        expect(subscription.googlePurchaseToken, 'google_token');
      });
    });

    group('convenience getters', () {
      test('isActive returns true for active status', () {
        final subscription = Subscription(
          id: '1',
          userId: 'user1',
          planId: 'plan1',
          planName: 'Basic Plan',
          price: 9.99,
          status: SubscriptionStatus.active,
          provider: 'stripe',
          currentPeriodStart: testStartDate,
          currentPeriodEnd: testEndDate,
          createdAt: testCreatedDate,
        );

        expect(subscription.isActive, true);
      });

      test('isActive returns false for non-active status', () {
        final subscription = Subscription(
          id: '1',
          userId: 'user1',
          planId: 'plan1',
          planName: 'Basic Plan',
          price: 9.99,
          status: SubscriptionStatus.canceled,
          provider: 'stripe',
          currentPeriodStart: testStartDate,
          currentPeriodEnd: testEndDate,
          createdAt: testCreatedDate,
        );

        expect(subscription.isActive, false);
      });

      test('isCanceled returns true for canceled status', () {
        final subscription = Subscription(
          id: '1',
          userId: 'user1',
          planId: 'plan1',
          planName: 'Basic Plan',
          price: 9.99,
          status: SubscriptionStatus.canceled,
          provider: 'stripe',
          currentPeriodStart: testStartDate,
          currentPeriodEnd: testEndDate,
          createdAt: testCreatedDate,
        );

        expect(subscription.isCanceled, true);
      });

      test('isCanceled returns false for non-canceled status', () {
        final subscription = Subscription(
          id: '1',
          userId: 'user1',
          planId: 'plan1',
          planName: 'Basic Plan',
          price: 9.99,
          status: SubscriptionStatus.active,
          provider: 'stripe',
          currentPeriodStart: testStartDate,
          currentPeriodEnd: testEndDate,
          createdAt: testCreatedDate,
        );

        expect(subscription.isCanceled, false);
      });

      test('isExpirationInFuture returns true for future dates', () {
        final futureDate = DateTime.now().add(const Duration(days: 30));
        final subscription = Subscription(
          id: '1',
          userId: 'user1',
          planId: 'plan1',
          planName: 'Basic Plan',
          price: 9.99,
          status: SubscriptionStatus.active,
          provider: 'stripe',
          currentPeriodStart: testStartDate,
          currentPeriodEnd: futureDate,
          createdAt: testCreatedDate,
        );

        expect(subscription.isExpirationInFuture, true);
      });

      test('isExpirationInFuture returns false for past dates', () {
        final pastDate = DateTime.now().subtract(const Duration(days: 30));
        final subscription = Subscription(
          id: '1',
          userId: 'user1',
          planId: 'plan1',
          planName: 'Basic Plan',
          price: 9.99,
          status: SubscriptionStatus.expired,
          provider: 'stripe',
          currentPeriodStart: testStartDate,
          currentPeriodEnd: pastDate,
          createdAt: testCreatedDate,
        );

        expect(subscription.isExpirationInFuture, false);
      });
    });

    group('statusFromString', () {
      test('parses all status strings correctly', () {
        expect(
          Subscription.statusFromString('ACTIVE'),
          SubscriptionStatus.active,
        );
        expect(
          Subscription.statusFromString('CANCELED'),
          SubscriptionStatus.canceled,
        );
        expect(
          Subscription.statusFromString('EXPIRED'),
          SubscriptionStatus.expired,
        );
        expect(
          Subscription.statusFromString('PAST_DUE'),
          SubscriptionStatus.pastDue,
        );
        expect(
          Subscription.statusFromString('TRIALING'),
          SubscriptionStatus.trialing,
        );
        expect(
          Subscription.statusFromString('PENDING'),
          SubscriptionStatus.pending,
        );
      });

      test('defaults to none for unknown status', () {
        expect(
          Subscription.statusFromString('UNKNOWN'),
          SubscriptionStatus.none,
        );
        expect(Subscription.statusFromString(''), SubscriptionStatus.none);
        expect(
          Subscription.statusFromString('invalid'),
          SubscriptionStatus.none,
        );
      });
    });

    group('statusToString', () {
      test('converts all statuses correctly', () {
        expect(
          Subscription.statusToString(SubscriptionStatus.active),
          'ACTIVE',
        );
        expect(
          Subscription.statusToString(SubscriptionStatus.canceled),
          'CANCELED',
        );
        expect(
          Subscription.statusToString(SubscriptionStatus.expired),
          'EXPIRED',
        );
        expect(
          Subscription.statusToString(SubscriptionStatus.pastDue),
          'PAST_DUE',
        );
        expect(
          Subscription.statusToString(SubscriptionStatus.trialing),
          'TRIALING',
        );
        expect(
          Subscription.statusToString(SubscriptionStatus.pending),
          'PENDING',
        );
      });

      test('returns null for none status', () {
        expect(Subscription.statusToString(SubscriptionStatus.none), null);
      });
    });

    group('fromJson', () {
      test('creates Subscription from JSON with minimal data', () {
        final json = {
          'currentPeriodStart': testStartDate.toIso8601String(),
          'currentPeriodEnd': testEndDate.toIso8601String(),
          'createdAt': testCreatedDate.toIso8601String(),
          'plan': {'id': 'plan1', 'name': 'Basic Plan', 'interval': 'month'},
        };

        final subscription = Subscription.fromJson(json);

        expect(subscription.id, '');
        expect(subscription.userId, '');
        expect(subscription.planId, 'plan1');
        expect(subscription.planName, 'Basic Plan');
        expect(subscription.price, 0.0);
        expect(subscription.status, SubscriptionStatus.none);
        expect(subscription.provider, '');
        expect(subscription.currentPeriodStart, testStartDate);
        expect(subscription.currentPeriodEnd, testEndDate);
        expect(subscription.createdAt, testCreatedDate);
        expect(subscription.canceledAt, null);
      });

      test('creates Subscription from JSON with all fields', () {
        final json = {
          'id': '1',
          'user': 'user1',
          'plan': {
            'id': 'plan1',
            'name': 'Basic Plan',
            'description': 'Basic subscription',
            'priceCents': 999,
            'currency': 'USD',
            'interval': 'month',
          },
          'price': 9.99,
          'status': 'ACTIVE',
          'isEntitled': false,
          'provider': 'stripe',
          'currentPeriodStart': testStartDate.toIso8601String(),
          'currentPeriodEnd': testEndDate.toIso8601String(),
          'canceledAt': testCanceledDate.toIso8601String(),
          'createdAt': testCreatedDate.toIso8601String(),
          'paymentId': 'pi_test123',
          'paymentMethodId': 'pm_test123',
          'paymentMethod': {
            'id': 'pm1',
            'userId': 'user1',
            'brand': 'Visa',
            'last4': '1234',
            'expMonth': '12',
            'expYear': '2025',
          },
          'stripeSubscriptionId': 'sub_test123',
          'appleOriginalTransactionId': 'apple_123',
          'googlePurchaseToken': 'google_token',
        };

        final subscription = Subscription.fromJson(json);

        expect(subscription.id, '1');
        expect(subscription.userId, 'user1');
        expect(subscription.planId, 'plan1');
        expect(subscription.planName, 'Basic Plan');
        expect(subscription.price, 9.99);
        expect(subscription.status, SubscriptionStatus.active);
        expect(subscription.provider, 'stripe');
        expect(subscription.currentPeriodStart, testStartDate);
        expect(subscription.currentPeriodEnd, testEndDate);
        expect(subscription.canceledAt, testCanceledDate);
        expect(subscription.createdAt, testCreatedDate);
        expect(subscription.paymentId, 'pi_test123');
        expect(subscription.paymentMethodId, 'pm_test123');
        expect(subscription.paymentMethod, isA<PaymentMethod>());
        expect(subscription.plan, isA<SubscriptionPlan>());
        expect(subscription.stripeSubscriptionId, 'sub_test123');
        expect(subscription.appleOriginalTransactionId, 'apple_123');
        expect(subscription.googlePurchaseToken, 'google_token');
      });

      test('prefers userId when provided', () {
        final json = {
          'id': '1',
          'userId': 'user123',
          'user': 'legacy-user',
          'plan': {'id': 'plan1', 'name': 'Basic Plan', 'interval': 'month'},
          'currentPeriodStart': testStartDate.toIso8601String(),
          'currentPeriodEnd': testEndDate.toIso8601String(),
          'createdAt': testCreatedDate.toIso8601String(),
        };

        final subscription = Subscription.fromJson(json);

        expect(subscription.userId, 'user123');
      });

      test('handles null canceledAt', () {
        final json = {
          'currentPeriodStart': testStartDate.toIso8601String(),
          'currentPeriodEnd': testEndDate.toIso8601String(),
          'createdAt': testCreatedDate.toIso8601String(),
          'canceledAt': null,
          'plan': {'id': 'plan1', 'name': 'Basic Plan', 'interval': 'month'},
        };

        final subscription = Subscription.fromJson(json);

        expect(subscription.canceledAt, null);
      });

      test('handles null paymentMethod and plan', () {
        final json = {
          'currentPeriodStart': testStartDate.toIso8601String(),
          'currentPeriodEnd': testEndDate.toIso8601String(),
          'createdAt': testCreatedDate.toIso8601String(),
          'paymentMethod': null,
          'plan': null,
        };

        final subscription = Subscription.fromJson(json);

        expect(subscription.paymentMethod, null);
        expect(subscription.plan, null);
      });
    });

    group('toJson', () {
      test('converts Subscription to JSON with all fields', () {
        final paymentMethod = PaymentMethod(
          id: 'pm1',
          userId: 'user1',
          brand: 'Visa',
          last4: '1234',
          expiryMonth: '12',
          expiryYear: '2025',
        );

        final subscription = Subscription(
          id: '1',
          userId: 'user1',
          planId: 'plan1',
          planName: 'Basic Plan',
          price: 9.99,
          status: SubscriptionStatus.active,
          provider: 'stripe',
          currentPeriodStart: testStartDate,
          currentPeriodEnd: testEndDate,
          canceledAt: testCanceledDate,
          createdAt: testCreatedDate,
          paymentId: 'pi_test123',
          paymentMethodId: 'pm_test123',
          paymentMethod: paymentMethod,
          stripeSubscriptionId: 'sub_test123',
          appleOriginalTransactionId: 'apple_123',
          googlePurchaseToken: 'google_token',
        );

        final json = subscription.toJson();

        expect(json, {
          'id': '1',
          'userId': 'user1',
          'user': 'user1',
          'plan': {'id': 'plan1', 'name': 'Basic Plan'},
          'price': 9.99,
          'status': 'ACTIVE',
          'isEntitled': false,
          'provider': 'stripe',
          'currentPeriodStart': testStartDate.toIso8601String(),
          'currentPeriodEnd': testEndDate.toIso8601String(),
          'canceledAt': testCanceledDate.toIso8601String(),
          'createdAt': testCreatedDate.toIso8601String(),
          'paymentId': 'pi_test123',
          'paymentMethodId': 'pm_test123',
          'paymentMethod': paymentMethod.toJson(),
          'stripeSubscriptionId': 'sub_test123',
          'appleOriginalTransactionId': 'apple_123',
          'googlePurchaseToken': 'google_token',
        });
      });

      test('handles null fields correctly', () {
        final subscription = Subscription(
          id: '1',
          userId: 'user1',
          planId: 'plan1',
          planName: 'Basic Plan',
          price: 9.99,
          status: SubscriptionStatus.none,
          provider: 'stripe',
          currentPeriodStart: testStartDate,
          currentPeriodEnd: testEndDate,
          createdAt: testCreatedDate,
        );

        final json = subscription.toJson();

        expect(json['canceledAt'], null);
        expect(json['paymentId'], null);
        expect(json['paymentMethodId'], null);
        expect(json['paymentMethod'], null);
        expect(json['stripeSubscriptionId'], null);
        expect(json['appleOriginalTransactionId'], null);
        expect(json['googlePurchaseToken'], null);
        expect(json['status'], null);
      });
    });

    group('serialization round trip', () {
      test('maintains data integrity through JSON conversion', () {
        final paymentMethod = PaymentMethod(
          id: 'pm1',
          userId: 'user1',
          brand: 'Visa',
          last4: '1234',
          expiryMonth: '12',
          expiryYear: '2025',
        );

        final originalSubscription = Subscription(
          id: '1',
          userId: 'user1',
          planId: 'plan1',
          planName: 'Basic Plan',
          price: 9.99,
          status: SubscriptionStatus.active,
          provider: 'stripe',
          currentPeriodStart: testStartDate,
          currentPeriodEnd: testEndDate,
          canceledAt: testCanceledDate,
          createdAt: testCreatedDate,
          paymentId: 'pi_test123',
          paymentMethodId: 'pm_test123',
          paymentMethod: paymentMethod,
          stripeSubscriptionId: 'sub_test123',
          appleOriginalTransactionId: 'apple_123',
          googlePurchaseToken: 'google_token',
        );

        final json = originalSubscription.toJson();
        final deserializedSubscription = Subscription.fromJson(json);

        expect(deserializedSubscription.id, originalSubscription.id);
        expect(deserializedSubscription.userId, originalSubscription.userId);
        expect(deserializedSubscription.planId, originalSubscription.planId);
        expect(
          deserializedSubscription.planName,
          originalSubscription.planName,
        );
        expect(deserializedSubscription.price, originalSubscription.price);
        expect(deserializedSubscription.status, originalSubscription.status);
        expect(
          deserializedSubscription.provider,
          originalSubscription.provider,
        );
        expect(
          deserializedSubscription.currentPeriodStart,
          originalSubscription.currentPeriodStart,
        );
        expect(
          deserializedSubscription.currentPeriodEnd,
          originalSubscription.currentPeriodEnd,
        );
        expect(
          deserializedSubscription.canceledAt,
          originalSubscription.canceledAt,
        );
        expect(
          deserializedSubscription.createdAt,
          originalSubscription.createdAt,
        );
        expect(
          deserializedSubscription.paymentId,
          originalSubscription.paymentId,
        );
        expect(
          deserializedSubscription.paymentMethodId,
          originalSubscription.paymentMethodId,
        );
        expect(
          deserializedSubscription.stripeSubscriptionId,
          originalSubscription.stripeSubscriptionId,
        );
        expect(
          deserializedSubscription.appleOriginalTransactionId,
          originalSubscription.appleOriginalTransactionId,
        );
        expect(
          deserializedSubscription.googlePurchaseToken,
          originalSubscription.googlePurchaseToken,
        );
      });
    });
  });
}
