import 'package:flutter_app/utils/currency.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('uses the number of decimals of the currency', () {
    expect(amountFromSmallestUnit(1999, 'USD'), 19.99);
    expect(amountFromSmallestUnit(1000, 'JPY'), 1000);
    expect(amountFromSmallestUnit(1500, 'kwd'), 1.5);
  });

  test('formats prices for people', () {
    expect(formatPrice(1999, 'usd', locale: 'en_US'), r'$19.99');
    expect(formatPrice(1000, 'JPY', locale: 'en_US'), '¥1,000');
    expect(formatPrice(1999, 'EUR', locale: 'de_DE'), contains('19,99'));
    expect(formatPrice(500, '', locale: 'en_US'), r'$5.00');
  });
}
