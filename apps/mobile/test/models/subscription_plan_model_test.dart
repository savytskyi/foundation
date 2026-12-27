import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/subscription_plan_model.dart';
import 'package:in_app_purchase/in_app_purchase.dart';

ProductDetails _buildProductDetails({String price = '\$9.99'}) {
  return ProductDetails(
    id: 'plan_1',
    title: 'Basic Plan',
    description: 'Basic subscription',
    price: price,
    rawPrice: 9.99,
    currencyCode: 'USD',
  );
}

void main() {
  group('SubscriptionPlan', () {
    group('constructor', () {
      test('creates SubscriptionPlan with required fields', () {
        final plan = SubscriptionPlan(
          id: '1',
          name: 'Basic Plan',
          description: 'Basic subscription',
          priceCents: 999,
          currency: 'USD',
          interval: 'month',
        );

        expect(plan.id, '1');
        expect(plan.name, 'Basic Plan');
        expect(plan.description, 'Basic subscription');
        expect(plan.priceCents, 999);
        expect(plan.currency, 'USD');
        expect(plan.interval, 'month');
        expect(plan.intervalCount, 1);
        expect(plan.stripeProductId, null);
        expect(plan.stripePriceId, null);
        expect(plan.appleProductId, null);
        expect(plan.googleProductId, null);
        expect(plan.iapProductDetails, null);
      });

      test('creates SubscriptionPlan with all fields', () {
        final productDetails = _buildProductDetails();

        final plan = SubscriptionPlan(
          id: '1',
          name: 'Basic Plan',
          description: 'Basic subscription',
          priceCents: 999,
          currency: 'USD',
          interval: 'month',
          intervalCount: 3,
          stripeProductId: 'prod_test123',
          stripePriceId: 'price_test123',
          appleProductId: 'com.app.basic',
          googleProductId: 'basic_subscription',
          iapProductDetails: productDetails,
        );

        expect(plan.id, '1');
        expect(plan.name, 'Basic Plan');
        expect(plan.description, 'Basic subscription');
        expect(plan.priceCents, 999);
        expect(plan.currency, 'USD');
        expect(plan.interval, 'month');
        expect(plan.intervalCount, 3);
        expect(plan.stripeProductId, 'prod_test123');
        expect(plan.stripePriceId, 'price_test123');
        expect(plan.appleProductId, 'com.app.basic');
        expect(plan.googleProductId, 'basic_subscription');
        expect(plan.iapProductDetails, productDetails);
      });
    });

    group('fromJson', () {
      test('creates SubscriptionPlan from JSON with minimal data', () {
        final json = {'id': '1', 'name': 'Basic Plan', 'interval': 'month'};

        final plan = SubscriptionPlan.fromJson(json);

        expect(plan.id, '1');
        expect(plan.name, 'Basic Plan');
        expect(plan.description, '');
        expect(plan.priceCents, 0);
        expect(plan.currency, 'USD');
        expect(plan.interval, 'month');
        expect(plan.intervalCount, 1);
        expect(plan.stripeProductId, null);
        expect(plan.stripePriceId, null);
        expect(plan.appleProductId, null);
        expect(plan.googleProductId, null);
        expect(plan.iapProductDetails, null);
      });

      test('creates SubscriptionPlan from JSON with all fields', () {
        final json = {
          'id': '1',
          'name': 'Basic Plan',
          'description': 'Basic subscription',
          'priceCents': 999,
          'currency': 'EUR',
          'interval': 'month',
          'intervalCount': 6,
          'stripeProductId': 'prod_test123',
          'stripePriceId': 'price_test123',
          'appleProductId': 'com.app.basic',
          'googleProductId': 'basic_subscription',
        };

        final plan = SubscriptionPlan.fromJson(json);

        expect(plan.id, '1');
        expect(plan.name, 'Basic Plan');
        expect(plan.description, 'Basic subscription');
        expect(plan.priceCents, 999);
        expect(plan.currency, 'EUR');
        expect(plan.interval, 'month');
        expect(plan.intervalCount, 6);
        expect(plan.stripeProductId, 'prod_test123');
        expect(plan.stripePriceId, 'price_test123');
        expect(plan.appleProductId, 'com.app.basic');
        expect(plan.googleProductId, 'basic_subscription');
        expect(plan.iapProductDetails, null);
      });

      test('handles null description (defaults to empty string)', () {
        final json = {
          'id': '1',
          'name': 'Basic Plan',
          'interval': 'month',
          'description': null,
        };

        final plan = SubscriptionPlan.fromJson(json);

        expect(plan.description, '');
      });

      test('handles missing priceCents (defaults to 0)', () {
        final json = {'id': '1', 'name': 'Basic Plan', 'interval': 'month'};

        final plan = SubscriptionPlan.fromJson(json);

        expect(plan.priceCents, 0);
      });

      test('handles missing currency (defaults to USD)', () {
        final json = {'id': '1', 'name': 'Basic Plan', 'interval': 'month'};

        final plan = SubscriptionPlan.fromJson(json);

        expect(plan.currency, 'USD');
      });

      test('parses snake_case interval_count', () {
        final json = {
          'id': '1',
          'name': 'Basic Plan',
          'interval': 'month',
          'interval_count': 2,
        };

        final plan = SubscriptionPlan.fromJson(json);

        expect(plan.intervalCount, 2);
      });

      test('parses string intervalCount values', () {
        final json = {
          'id': '1',
          'name': 'Annual Plan',
          'interval': 'year',
          'intervalCount': '12',
        };

        final plan = SubscriptionPlan.fromJson(json);

        expect(plan.intervalCount, 12);
      });
    });

    group('toJson', () {
      test('converts SubscriptionPlan to JSON with all fields', () {
        final plan = SubscriptionPlan(
          id: '1',
          name: 'Basic Plan',
          description: 'Basic subscription',
          priceCents: 999,
          currency: 'USD',
          interval: 'month',
          stripeProductId: 'prod_test123',
          stripePriceId: 'price_test123',
          appleProductId: 'com.app.basic',
          googleProductId: 'basic_subscription',
        );

        final json = plan.toJson();

        expect(json, {
          'id': '1',
          'name': 'Basic Plan',
          'description': 'Basic subscription',
          'priceCents': 999,
          'currency': 'USD',
          'interval': 'month',
          'intervalCount': 1,
          'stripeProductId': 'prod_test123',
          'stripePriceId': 'price_test123',
          'appleProductId': 'com.app.basic',
          'googleProductId': 'basic_subscription',
        });
      });

      test('converts SubscriptionPlan to JSON with null fields', () {
        final plan = SubscriptionPlan(
          id: '1',
          name: 'Basic Plan',
          description: 'Basic subscription',
          priceCents: 999,
          currency: 'USD',
          interval: 'month',
        );

        final json = plan.toJson();

        expect(json, {
          'id': '1',
          'name': 'Basic Plan',
          'description': 'Basic subscription',
          'priceCents': 999,
          'currency': 'USD',
          'interval': 'month',
          'intervalCount': 1,
          'stripeProductId': null,
          'stripePriceId': null,
          'appleProductId': null,
          'googleProductId': null,
        });
      });

      test('does not include iapProductDetails in JSON', () {
        final productDetails = _buildProductDetails();
        final plan = SubscriptionPlan(
          id: '1',
          name: 'Basic Plan',
          description: 'Basic subscription',
          priceCents: 999,
          currency: 'USD',
          interval: 'month',
          iapProductDetails: productDetails,
        );

        final json = plan.toJson();

        expect(json.containsKey('iapProductDetails'), false);
      });
    });

    group('copyWithIAPDetails', () {
      test('creates copy with new IAP details', () {
        final originalPlan = SubscriptionPlan(
          id: '1',
          name: 'Basic Plan',
          description: 'Basic subscription',
          priceCents: 999,
          currency: 'USD',
          interval: 'month',
        );

        final productDetails = _buildProductDetails();
        final copiedPlan = originalPlan.copyWithIAPDetails(productDetails);

        expect(copiedPlan.id, originalPlan.id);
        expect(copiedPlan.name, originalPlan.name);
        expect(copiedPlan.description, originalPlan.description);
        expect(copiedPlan.priceCents, originalPlan.priceCents);
        expect(copiedPlan.currency, originalPlan.currency);
        expect(copiedPlan.interval, originalPlan.interval);
        expect(copiedPlan.intervalCount, originalPlan.intervalCount);
        expect(copiedPlan.stripeProductId, originalPlan.stripeProductId);
        expect(copiedPlan.stripePriceId, originalPlan.stripePriceId);
        expect(copiedPlan.appleProductId, originalPlan.appleProductId);
        expect(copiedPlan.googleProductId, originalPlan.googleProductId);
        expect(copiedPlan.iapProductDetails, productDetails);
      });

      test('creates copy with null IAP details', () {
        final productDetails = _buildProductDetails();
        final originalPlan = SubscriptionPlan(
          id: '1',
          name: 'Basic Plan',
          description: 'Basic subscription',
          priceCents: 999,
          currency: 'USD',
          interval: 'month',
          iapProductDetails: productDetails,
        );

        final copiedPlan = originalPlan.copyWithIAPDetails(null);

        expect(copiedPlan.iapProductDetails, null);
      });
    });

    group('convenience getters', () {
      test('price returns correct decimal value', () {
        final plan = SubscriptionPlan(
          id: '1',
          name: 'Basic Plan',
          description: 'Basic subscription',
          priceCents: 999,
          currency: 'USD',
          interval: 'month',
        );

        expect(plan.price, 9.99);
      });

      test('formattedPrice returns correct format', () {
        final plan = SubscriptionPlan(
          id: '1',
          name: 'Basic Plan',
          description: 'Basic subscription',
          priceCents: 999,
          currency: 'USD',
          interval: 'month',
        );

        expect(plan.formattedPrice, '\$9.99');
      });

      test('formattedPriceWithInterval returns correct format', () {
        final plan = SubscriptionPlan(
          id: '1',
          name: 'Basic Plan',
          description: 'Basic subscription',
          priceCents: 999,
          currency: 'USD',
          interval: 'month',
        );

        expect(plan.formattedPriceWithInterval, '\$9.99 / month');
      });

      test('displayPrice returns IAP price when available', () {
        final productDetails = _buildProductDetails(price: '\$9.99');

        final plan = SubscriptionPlan(
          id: '1',
          name: 'Basic Plan',
          description: 'Basic subscription',
          priceCents: 999,
          currency: 'USD',
          interval: 'month',
          iapProductDetails: productDetails,
        );

        expect(plan.displayPrice, '\$9.99 / month');
      });

      test('displayPrice returns formatted price when IAP not available', () {
        final plan = SubscriptionPlan(
          id: '1',
          name: 'Basic Plan',
          description: 'Basic subscription',
          priceCents: 999,
          currency: 'USD',
          interval: 'month',
        );

        expect(plan.displayPrice, '\$9.99 / month');
      });
    });

    group('serialization round trip', () {
      test('maintains data integrity through JSON conversion', () {
        final originalPlan = SubscriptionPlan(
          id: '1',
          name: 'Basic Plan',
          description: 'Basic subscription',
          priceCents: 999,
          currency: 'EUR',
          interval: 'year',
          intervalCount: 12,
          stripeProductId: 'prod_test123',
          stripePriceId: 'price_test123',
          appleProductId: 'com.app.basic',
          googleProductId: 'basic_subscription',
        );

        final json = originalPlan.toJson();
        final deserializedPlan = SubscriptionPlan.fromJson(json);

        expect(deserializedPlan.id, originalPlan.id);
        expect(deserializedPlan.name, originalPlan.name);
        expect(deserializedPlan.description, originalPlan.description);
        expect(deserializedPlan.priceCents, originalPlan.priceCents);
        expect(deserializedPlan.currency, originalPlan.currency);
        expect(deserializedPlan.interval, originalPlan.interval);
        expect(deserializedPlan.intervalCount, originalPlan.intervalCount);
        expect(deserializedPlan.stripeProductId, originalPlan.stripeProductId);
        expect(deserializedPlan.stripePriceId, originalPlan.stripePriceId);
        expect(deserializedPlan.appleProductId, originalPlan.appleProductId);
        expect(deserializedPlan.googleProductId, originalPlan.googleProductId);
        expect(
          deserializedPlan.iapProductDetails,
          null,
        ); // This is always null from JSON
      });
    });
  });
}
