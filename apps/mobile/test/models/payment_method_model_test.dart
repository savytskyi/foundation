import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/payment_method_model.dart';

void main() {
  group('PaymentMethodType', () {
    test('has correct values', () {
      expect(PaymentMethodType.values, [
        PaymentMethodType.stripe,
        PaymentMethodType.iap,
      ]);
    });
  });

  group('PaymentMethod', () {
    group('constructor', () {
      test('creates PaymentMethod with required fields', () {
        final paymentMethod = PaymentMethod(
          id: '1',
          userId: 'user1',
          brand: 'Visa',
          last4: '1234',
          expiryMonth: '12',
          expiryYear: '2025',
        );

        expect(paymentMethod.id, '1');
        expect(paymentMethod.userId, 'user1');
        expect(paymentMethod.brand, 'Visa');
        expect(paymentMethod.last4, '1234');
        expect(paymentMethod.expiryMonth, '12');
        expect(paymentMethod.expiryYear, '2025');
        expect(paymentMethod.isDefault, false);
        expect(paymentMethod.type, PaymentMethodType.stripe);
        expect(paymentMethod.stripePaymentMethodId, null);
      });

      test('creates PaymentMethod with all fields', () {
        final paymentMethod = PaymentMethod(
          id: '1',
          userId: 'user1',
          brand: 'Visa',
          last4: '1234',
          expiryMonth: '12',
          expiryYear: '2025',
          isDefault: true,
          type: PaymentMethodType.iap,
          stripePaymentMethodId: 'pm_test123',
        );

        expect(paymentMethod.id, '1');
        expect(paymentMethod.userId, 'user1');
        expect(paymentMethod.brand, 'Visa');
        expect(paymentMethod.last4, '1234');
        expect(paymentMethod.expiryMonth, '12');
        expect(paymentMethod.expiryYear, '2025');
        expect(paymentMethod.isDefault, true);
        expect(paymentMethod.type, PaymentMethodType.iap);
        expect(paymentMethod.stripePaymentMethodId, 'pm_test123');
      });
    });

    group('fromJson', () {
      test('creates PaymentMethod from JSON with minimal data', () {
        final json = {
          'id': '1',
          'userId': 'user1',
          'brand': 'Visa',
          'last4': '1234',
          'expMonth': '12',
          'expYear': '2025',
        };

        final paymentMethod = PaymentMethod.fromJson(json);

        expect(paymentMethod.id, '1');
        expect(paymentMethod.userId, 'user1');
        expect(paymentMethod.brand, 'Visa');
        expect(paymentMethod.last4, '1234');
        expect(paymentMethod.expiryMonth, '12');
        expect(paymentMethod.expiryYear, '2025');
        expect(paymentMethod.isDefault, false);
        expect(paymentMethod.type, PaymentMethodType.stripe);
        expect(paymentMethod.stripePaymentMethodId, null);
      });

      test('creates PaymentMethod from JSON with integer expiry values', () {
        final json = {
          'id': '1',
          'userId': 'user1',
          'brand': 'Visa',
          'last4': '1234',
          'expMonth': 12,
          'expYear': 2025,
        };

        final paymentMethod = PaymentMethod.fromJson(json);

        expect(paymentMethod.expiryMonth, '12');
        expect(paymentMethod.expiryYear, '2025');
      });

      test('creates PaymentMethod from JSON with all fields', () {
        final json = {
          'id': '1',
          'userId': 'user1',
          'brand': 'Visa',
          'last4': '1234',
          'expMonth': '12',
          'expYear': '2025',
          'isDefault': true,
          'type': 'IAP',
          'stripePaymentMethodId': 'pm_test123',
        };

        final paymentMethod = PaymentMethod.fromJson(json);

        expect(paymentMethod.id, '1');
        expect(paymentMethod.userId, 'user1');
        expect(paymentMethod.brand, 'Visa');
        expect(paymentMethod.last4, '1234');
        expect(paymentMethod.expiryMonth, '12');
        expect(paymentMethod.expiryYear, '2025');
        expect(paymentMethod.isDefault, true);
        expect(paymentMethod.type, PaymentMethodType.iap);
        expect(paymentMethod.stripePaymentMethodId, 'pm_test123');
      });

      test('handles missing isDefault field (defaults to false)', () {
        final json = {
          'id': '1',
          'userId': 'user1',
          'brand': 'Visa',
          'last4': '1234',
          'expMonth': '12',
          'expYear': '2025',
        };

        final paymentMethod = PaymentMethod.fromJson(json);

        expect(paymentMethod.isDefault, false);
      });

      test('handles missing type field (defaults to stripe)', () {
        final json = {
          'id': '1',
          'userId': 'user1',
          'brand': 'Visa',
          'last4': '1234',
          'expMonth': '12',
          'expYear': '2025',
        };

        final paymentMethod = PaymentMethod.fromJson(json);

        expect(paymentMethod.type, PaymentMethodType.stripe);
      });
    });

    group('toJson', () {
      test('converts PaymentMethod to JSON with stripe type', () {
        final paymentMethod = PaymentMethod(
          id: '1',
          userId: 'user1',
          brand: 'Visa',
          last4: '1234',
          expiryMonth: '12',
          expiryYear: '2025',
          isDefault: true,
          type: PaymentMethodType.stripe,
          stripePaymentMethodId: 'pm_test123',
        );

        final json = paymentMethod.toJson();

        expect(json, {
          'id': '1',
          'userId': 'user1',
          'brand': 'Visa',
          'last4': '1234',
          'expMonth': '12',
          'expYear': '2025',
          'isDefault': true,
          'type': 'CARD',
          'stripePaymentMethodId': 'pm_test123',
        });
      });

      test('converts PaymentMethod to JSON with IAP type', () {
        final paymentMethod = PaymentMethod(
          id: '1',
          userId: 'user1',
          brand: 'Apple',
          last4: '1234',
          expiryMonth: '12',
          expiryYear: '2025',
          isDefault: false,
          type: PaymentMethodType.iap,
          stripePaymentMethodId: null,
        );

        final json = paymentMethod.toJson();

        expect(json, {
          'id': '1',
          'userId': 'user1',
          'brand': 'Apple',
          'last4': '1234',
          'expMonth': '12',
          'expYear': '2025',
          'isDefault': false,
          'type': 'IAP',
          'stripePaymentMethodId': null,
        });
      });
    });

    group('_parseType', () {
      test('parses IAP types correctly', () {
        expect(
          PaymentMethod.fromJson({
            'id': '1',
            'userId': '1',
            'type': 'IAP',
          }).type,
          PaymentMethodType.iap,
        );
        expect(
          PaymentMethod.fromJson({
            'id': '1',
            'userId': '1',
            'type': 'APPLE',
          }).type,
          PaymentMethodType.iap,
        );
        expect(
          PaymentMethod.fromJson({
            'id': '1',
            'userId': '1',
            'type': 'GOOGLE',
          }).type,
          PaymentMethodType.iap,
        );
        expect(
          PaymentMethod.fromJson({
            'id': '1',
            'userId': '1',
            'type': 'iap',
          }).type,
          PaymentMethodType.iap,
        );
        expect(
          PaymentMethod.fromJson({
            'id': '1',
            'userId': '1',
            'type': 'apple',
          }).type,
          PaymentMethodType.iap,
        );
        expect(
          PaymentMethod.fromJson({
            'id': '1',
            'userId': '1',
            'type': 'google',
          }).type,
          PaymentMethodType.iap,
        );
      });

      test('parses stripe types correctly', () {
        expect(
          PaymentMethod.fromJson({
            'id': '1',
            'userId': '1',
            'type': 'CARD',
          }).type,
          PaymentMethodType.stripe,
        );
        expect(
          PaymentMethod.fromJson({
            'id': '1',
            'userId': '1',
            'type': 'STRIPE',
          }).type,
          PaymentMethodType.stripe,
        );
        expect(
          PaymentMethod.fromJson({
            'id': '1',
            'userId': '1',
            'type': 'card',
          }).type,
          PaymentMethodType.stripe,
        );
        expect(
          PaymentMethod.fromJson({
            'id': '1',
            'userId': '1',
            'type': 'stripe',
          }).type,
          PaymentMethodType.stripe,
        );
      });

      test('defaults to stripe for unknown types', () {
        expect(
          PaymentMethod.fromJson({
            'id': '1',
            'userId': '1',
            'type': 'UNKNOWN',
          }).type,
          PaymentMethodType.stripe,
        );
        expect(
          PaymentMethod.fromJson({
            'id': '1',
            'userId': '1',
            'type': 'PAYPAL',
          }).type,
          PaymentMethodType.stripe,
        );
        expect(
          PaymentMethod.fromJson({'id': '1', 'userId': '1', 'type': ''}).type,
          PaymentMethodType.stripe,
        );
      });
    });

    group('convenience methods', () {
      test('displayName returns correct format', () {
        final paymentMethod = PaymentMethod(
          id: '1',
          userId: 'user1',
          brand: 'Visa',
          last4: '1234',
          expiryMonth: '12',
          expiryYear: '2025',
        );

        expect(paymentMethod.displayName, 'Visa •••• 1234');
      });

      test('expiryDate returns correct format', () {
        final paymentMethod = PaymentMethod(
          id: '1',
          userId: 'user1',
          brand: 'Visa',
          last4: '1234',
          expiryMonth: '12',
          expiryYear: '2025',
        );

        expect(paymentMethod.expiryDate, '12/2025');
      });

      test('handles null values in convenience methods', () {
        final paymentMethod = PaymentMethod(
          id: '1',
          userId: 'user1',
          brand: null,
          last4: null,
          expiryMonth: null,
          expiryYear: null,
        );

        expect(paymentMethod.displayName, 'null •••• null');
        expect(paymentMethod.expiryDate, 'null/null');
      });
    });

    group('serialization round trip', () {
      test('maintains data integrity through JSON conversion', () {
        final originalPaymentMethod = PaymentMethod(
          id: '1',
          userId: 'user1',
          brand: 'Visa',
          last4: '1234',
          expiryMonth: '12',
          expiryYear: '2025',
          isDefault: true,
          type: PaymentMethodType.iap,
          stripePaymentMethodId: 'pm_test123',
        );

        final json = originalPaymentMethod.toJson();
        final deserializedPaymentMethod = PaymentMethod.fromJson(json);

        expect(deserializedPaymentMethod.id, originalPaymentMethod.id);
        expect(deserializedPaymentMethod.userId, originalPaymentMethod.userId);
        expect(deserializedPaymentMethod.brand, originalPaymentMethod.brand);
        expect(deserializedPaymentMethod.last4, originalPaymentMethod.last4);
        expect(
          deserializedPaymentMethod.expiryMonth,
          originalPaymentMethod.expiryMonth,
        );
        expect(
          deserializedPaymentMethod.expiryYear,
          originalPaymentMethod.expiryYear,
        );
        expect(
          deserializedPaymentMethod.isDefault,
          originalPaymentMethod.isDefault,
        );
        expect(deserializedPaymentMethod.type, originalPaymentMethod.type);
        expect(
          deserializedPaymentMethod.stripePaymentMethodId,
          originalPaymentMethod.stripePaymentMethodId,
        );
      });
    });
  });
}
