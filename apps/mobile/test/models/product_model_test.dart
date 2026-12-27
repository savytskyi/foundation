import 'package:flutter_test/flutter_test.dart';
import 'package:in_app_purchase/in_app_purchase.dart';
import 'package:flutter_app/models/product_model.dart';

ProductDetails _buildProductDetails({String price = '\$9.99'}) {
  return ProductDetails(
    id: 'product_1',
    title: 'Test Product',
    description: 'Test Description',
    price: price,
    rawPrice: 9.99,
    currencyCode: 'USD',
  );
}

void main() {
  group('Product Model', () {
    group('constructor', () {
      test('creates Product with required fields', () {
        final product = Product(
          id: '1',
          name: 'Test Product',
          description: 'A test product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 100,
        );

        expect(product.id, '1');
        expect(product.name, 'Test Product');
        expect(product.description, 'A test product');
        expect(product.priceCents, 999);
        expect(product.currency, 'USD');
        expect(product.isConsumable, true);
        expect(product.value, 100);
        expect(product.metadata, null);
        expect(product.appleProductId, null);
        expect(product.googleProductId, null);
        expect(product.stripeProductId, null);
        expect(product.iapProductDetails, null);
      });

      test('creates Product with all fields', () {
        final productDetails = _buildProductDetails();
        final metadata = {'type': 'credits', 'category': 'premium'};

        final product = Product(
          id: '1',
          name: 'Test Product',
          description: 'A test product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 100,
          metadata: metadata,
          appleProductId: 'com.app.product1',
          googleProductId: 'product1_android',
          stripeProductId: 'prod_stripe123',
          iapProductDetails: productDetails,
        );

        expect(product.metadata, metadata);
        expect(product.appleProductId, 'com.app.product1');
        expect(product.googleProductId, 'product1_android');
        expect(product.stripeProductId, 'prod_stripe123');
        expect(product.iapProductDetails, productDetails);
      });
    });

    group('fromJson', () {
      test('creates Product from JSON with minimal data', () {
        final json = {'id': '1', 'name': 'Test Product'};

        final product = Product.fromJson(json);

        expect(product.id, '1');
        expect(product.name, 'Test Product');
        expect(product.description, '');
        expect(product.priceCents, 0);
        expect(product.currency, 'USD');
        expect(product.isConsumable, true);
        expect(product.value, 0);
        expect(product.metadata, null);
        expect(product.appleProductId, null);
        expect(product.googleProductId, null);
        expect(product.stripeProductId, null);
      });

      test('creates Product from JSON with all fields', () {
        final metadata = {'type': 'credits', 'category': 'premium'};
        final json = {
          'id': '1',
          'name': 'Test Product',
          'description': 'A test product',
          'priceCents': 999,
          'currency': 'EUR',
          'isConsumable': false,
          'value': 100,
          'metadata': metadata,
          'appleProductId': 'com.app.product1',
          'googleProductId': 'product1_android',
          'stripeProductId': 'prod_stripe123',
        };

        final product = Product.fromJson(json);

        expect(product.id, '1');
        expect(product.name, 'Test Product');
        expect(product.description, 'A test product');
        expect(product.priceCents, 999);
        expect(product.currency, 'EUR');
        expect(product.isConsumable, false);
        expect(product.value, 100);
        expect(product.metadata, metadata);
        expect(product.appleProductId, 'com.app.product1');
        expect(product.googleProductId, 'product1_android');
        expect(product.stripeProductId, 'prod_stripe123');
      });

      test('handles null/missing fields with defaults', () {
        final json = {
          'id': '1',
          'name': 'Test Product',
          'description': null,
          'priceCents': null,
          'currency': null,
          'isConsumable': null,
          'value': null,
        };

        final product = Product.fromJson(json);

        expect(product.description, '');
        expect(product.priceCents, 0);
        expect(product.currency, 'USD');
        expect(product.isConsumable, true);
        expect(product.value, 0);
      });
    });

    group('toJson', () {
      test('converts Product to JSON with all fields', () {
        final metadata = {'type': 'credits', 'category': 'premium'};
        final product = Product(
          id: '1',
          name: 'Test Product',
          description: 'A test product',
          priceCents: 999,
          currency: 'EUR',
          isConsumable: false,
          value: 100,
          metadata: metadata,
          appleProductId: 'com.app.product1',
          googleProductId: 'product1_android',
          stripeProductId: 'prod_stripe123',
        );

        final json = product.toJson();

        expect(json, {
          'id': '1',
          'name': 'Test Product',
          'description': 'A test product',
          'priceCents': 999,
          'currency': 'EUR',
          'isConsumable': false,
          'value': 100,
          'metadata': metadata,
          'appleProductId': 'com.app.product1',
          'googleProductId': 'product1_android',
          'stripeProductId': 'prod_stripe123',
        });
      });

      test('converts Product to JSON with null fields', () {
        final product = Product(
          id: '1',
          name: 'Test Product',
          description: 'A test product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 100,
        );

        final json = product.toJson();

        expect(json, {
          'id': '1',
          'name': 'Test Product',
          'description': 'A test product',
          'priceCents': 999,
          'currency': 'USD',
          'isConsumable': true,
          'value': 100,
          'metadata': null,
          'appleProductId': null,
          'googleProductId': null,
          'stripeProductId': null,
        });
      });

      test('does not include iapProductDetails in JSON', () {
        final productDetails = _buildProductDetails();
        final product = Product(
          id: '1',
          name: 'Test Product',
          description: 'A test product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 100,
          iapProductDetails: productDetails,
        );

        final json = product.toJson();

        expect(json.containsKey('iapProductDetails'), false);
      });
    });

    group('copyWithIAPDetails', () {
      test('creates copy with new IAP details', () {
        final originalProduct = Product(
          id: '1',
          name: 'Test Product',
          description: 'A test product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 100,
        );

        final productDetails = _buildProductDetails();
        final copiedProduct = originalProduct.copyWithIAPDetails(
          productDetails,
        );

        expect(copiedProduct.id, originalProduct.id);
        expect(copiedProduct.name, originalProduct.name);
        expect(copiedProduct.description, originalProduct.description);
        expect(copiedProduct.priceCents, originalProduct.priceCents);
        expect(copiedProduct.currency, originalProduct.currency);
        expect(copiedProduct.isConsumable, originalProduct.isConsumable);
        expect(copiedProduct.value, originalProduct.value);
        expect(copiedProduct.metadata, originalProduct.metadata);
        expect(copiedProduct.appleProductId, originalProduct.appleProductId);
        expect(copiedProduct.googleProductId, originalProduct.googleProductId);
        expect(copiedProduct.stripeProductId, originalProduct.stripeProductId);
        expect(copiedProduct.iapProductDetails, productDetails);
      });

      test('creates copy with null IAP details', () {
        final productDetails = _buildProductDetails();
        final originalProduct = Product(
          id: '1',
          name: 'Test Product',
          description: 'A test product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 100,
          iapProductDetails: productDetails,
        );

        final copiedProduct = originalProduct.copyWithIAPDetails(null);

        expect(copiedProduct.iapProductDetails, null);
        expect(copiedProduct.id, originalProduct.id);
      });
    });

    group('convenience getters', () {
      test('price returns correct decimal value', () {
        final product = Product(
          id: '1',
          name: 'Test Product',
          description: 'A test product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 100,
        );

        expect(product.price, 9.99);
      });

      test('formattedPrice returns correct format', () {
        final product = Product(
          id: '1',
          name: 'Test Product',
          description: 'A test product',
          priceCents: 1250,
          currency: 'USD',
          isConsumable: true,
          value: 100,
        );

        expect(product.formattedPrice, '\$12.50');
      });

      test('displayPrice returns IAP price when available', () {
        final productDetails = _buildProductDetails(price: '€9.99');

        final product = Product(
          id: '1',
          name: 'Test Product',
          description: 'A test product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 100,
          iapProductDetails: productDetails,
        );

        expect(product.displayPrice, '€9.99');
      });

      test('displayPrice returns formatted price when IAP not available', () {
        final product = Product(
          id: '1',
          name: 'Test Product',
          description: 'A test product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 100,
        );

        expect(product.displayPrice, '\$9.99');
      });
    });

    group('helper methods', () {
      test('isCreditsProduct returns true for credits type', () {
        final product = Product(
          id: '1',
          name: 'Credits Pack',
          description: 'A credits product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 100,
          metadata: {'type': 'credits'},
        );

        expect(product.isCreditsProduct, true);
      });

      test('isCreditsProduct returns false for non-credits type', () {
        final product = Product(
          id: '1',
          name: 'Premium Pack',
          description: 'A premium product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 100,
          metadata: {'type': 'premium_pack'},
        );

        expect(product.isCreditsProduct, false);
      });

      test('isCreditsProduct returns false when metadata is null', () {
        final product = Product(
          id: '1',
          name: 'Product',
          description: 'A product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 100,
        );

        expect(product.isCreditsProduct, false);
      });

      test('isPremiumPackProduct returns true for premium_pack type', () {
        final product = Product(
          id: '1',
          name: 'Premium Pack',
          description: 'A premium product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 100,
          metadata: {'type': 'premium_pack'},
        );

        expect(product.isPremiumPackProduct, true);
      });

      test('isPremiumPackProduct returns false for non-premium type', () {
        final product = Product(
          id: '1',
          name: 'Credits Pack',
          description: 'A credits product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 100,
          metadata: {'type': 'credits'},
        );

        expect(product.isPremiumPackProduct, false);
      });

      test('creditAmount returns value for credits products', () {
        final product = Product(
          id: '1',
          name: 'Credits Pack',
          description: 'A credits product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 500,
          metadata: {'type': 'credits'},
        );

        expect(product.creditAmount, 500);
      });

      test('creditAmount returns 0 for non-credits products', () {
        final product = Product(
          id: '1',
          name: 'Premium Pack',
          description: 'A premium product',
          priceCents: 999,
          currency: 'USD',
          isConsumable: true,
          value: 100,
          metadata: {'type': 'premium_pack'},
        );

        expect(product.creditAmount, 0);
      });
    });

    group('serialization round trip', () {
      test('maintains data integrity through JSON conversion', () {
        final metadata = {'type': 'credits', 'category': 'premium'};
        final originalProduct = Product(
          id: '1',
          name: 'Test Product',
          description: 'A test product',
          priceCents: 1299,
          currency: 'EUR',
          isConsumable: false,
          value: 250,
          metadata: metadata,
          appleProductId: 'com.app.product1',
          googleProductId: 'product1_android',
          stripeProductId: 'prod_stripe123',
        );

        final json = originalProduct.toJson();
        final deserializedProduct = Product.fromJson(json);

        expect(deserializedProduct.id, originalProduct.id);
        expect(deserializedProduct.name, originalProduct.name);
        expect(deserializedProduct.description, originalProduct.description);
        expect(deserializedProduct.priceCents, originalProduct.priceCents);
        expect(deserializedProduct.currency, originalProduct.currency);
        expect(deserializedProduct.isConsumable, originalProduct.isConsumable);
        expect(deserializedProduct.value, originalProduct.value);
        expect(deserializedProduct.metadata, originalProduct.metadata);
        expect(
          deserializedProduct.appleProductId,
          originalProduct.appleProductId,
        );
        expect(
          deserializedProduct.googleProductId,
          originalProduct.googleProductId,
        );
        expect(
          deserializedProduct.stripeProductId,
          originalProduct.stripeProductId,
        );
        expect(
          deserializedProduct.iapProductDetails,
          null,
        ); // This is always null from JSON
      });
    });
  });
}
