@TestOn('browser')
library;

import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/services/stripe_service.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('StripeService is available on web', () {
    final stripeService = StripeService();
    expect(stripeService.isAvailable, isTrue);
  });
}
