import 'dart:math';

import 'package:intl/intl.dart';

// The API sends amounts in the smallest unit of the currency, following
// Stripe: https://docs.stripe.com/currencies#zero-decimal
const _noDecimals = {
  'BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', //
  'PYG', 'RWF', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
};
const _threeDecimals = {'BHD', 'JOD', 'KWD', 'OMR', 'TND'};

int currencyDecimals(String currency) {
  final code = currency.trim().toUpperCase();
  if (_noDecimals.contains(code)) return 0;
  return _threeDecimals.contains(code) ? 3 : 2;
}

/// `1999` USD is `19.99`; `1000` JPY is `1000`.
double amountFromSmallestUnit(int amount, String currency) =>
    amount / pow(10, currencyDecimals(currency));

String formatPrice(int amount, String currency, {String? locale}) {
  final code = currency.trim().toUpperCase();
  return NumberFormat.simpleCurrency(
    locale: locale,
    name: code.isEmpty ? 'USD' : code,
    decimalDigits: currencyDecimals(code),
  ).format(amountFromSmallestUnit(amount, code));
}
