import 'package:flutter/foundation.dart' show kIsWeb, visibleForTesting;
import 'package:flutter/widgets.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:flutter_stripe/flutter_stripe.dart';

class StripeService {
  static final StripeService _instance = StripeService._internal();
  factory StripeService() => _instance;
  StripeService._internal();

  bool _isInitialized = false;

  @visibleForTesting
  void resetForTests() {
    _isInitialized = false;
  }

  // Check if Stripe is available on the current platform
  bool get isAvailable =>
      kIsWeb || PlatformHelper.isIOS || PlatformHelper.isAndroid;

  // Initialize Stripe with your publishable key
  Future<bool> initialize(String publishableKey) async {
    if (!isAvailable || publishableKey.trim().isEmpty) return false;

    try {
      Stripe.publishableKey = publishableKey;
      await Stripe.instance.applySettings();
      _isInitialized = true;
      return true;
    } catch (e) {
      AppLogger.logError('StripeService.initialize', e);
      _isInitialized = false;
      return false;
    }
  }

  StripePaymentResult _unsupportedClientSideFulfillment(String operation) {
    return StripePaymentResult(
      status: StripeResultStatus.error,
      error: '$operation must be completed through the backend Stripe flow',
    );
  }

  // Raw card entry is intentionally unsupported. Use CardField + SetupIntent.
  Future<StripePaymentResult> createPaymentMethod({
    required String number,
    required String expiryMonth,
    required String expiryYear,
    required String cvc,
    String? name,
  }) async {
    return _unsupportedClientSideFulfillment(
      'Manual card payment method creation',
    );
  }

  // Kept for compatibility; payment method creation should use SetupIntent.
  Future<StripePaymentResult> collectCardDetails(BuildContext context) async {
    return _unsupportedClientSideFulfillment('Standalone card collection');
  }

  Future<StripePaymentResult> confirmSetupIntent({
    required String clientSecret,
    BillingDetails? billingDetails,
  }) async {
    if (!_isInitialized) {
      return StripePaymentResult(
        status: StripeResultStatus.error,
        error: 'Stripe not initialized',
      );
    }

    try {
      final setupIntent = await Stripe.instance.confirmSetupIntent(
        paymentIntentClientSecret: clientSecret,
        params: PaymentMethodParams.card(
          paymentMethodData: PaymentMethodData(billingDetails: billingDetails),
        ),
      );

      if (setupIntent.status.toLowerCase() != 'succeeded') {
        return StripePaymentResult(
          status: StripeResultStatus.error,
          error: 'Card setup did not complete.',
        );
      }

      if (setupIntent.paymentMethodId.trim().isEmpty) {
        return StripePaymentResult(
          status: StripeResultStatus.error,
          error: 'Setup intent confirmation did not return a payment method',
        );
      }

      return StripePaymentResult(
        status: StripeResultStatus.success,
        paymentMethodId: setupIntent.paymentMethodId,
      );
    } catch (e) {
      AppLogger.logError('StripeService.confirmSetupIntent', e);
      return StripePaymentResult(
        status: StripeResultStatus.error,
        error: e.toString(),
      );
    }
  }

  Future<StripePaymentResult> confirmPaymentIntent({
    required String clientSecret,
    required String paymentMethodId,
  }) async {
    if (!_isInitialized) {
      return StripePaymentResult(
        status: StripeResultStatus.error,
        error: 'Stripe not initialized',
      );
    }

    try {
      final paymentIntent = await Stripe.instance.confirmPayment(
        paymentIntentClientSecret: clientSecret,
        data: PaymentMethodParams.cardFromMethodId(
          paymentMethodData: PaymentMethodDataCardFromMethod(
            paymentMethodId: paymentMethodId,
          ),
        ),
      );

      return StripePaymentResult(
        status: switch (paymentIntent.status) {
          PaymentIntentsStatus.Succeeded => StripeResultStatus.success,
          PaymentIntentsStatus.Processing => StripeResultStatus.processing,
          PaymentIntentsStatus.Canceled => StripeResultStatus.canceled,
          _ => StripeResultStatus.error,
        },
        paymentIntentId: paymentIntent.id,
        paidAmountCents:
            paymentIntent.status == PaymentIntentsStatus.Succeeded &&
                paymentIntent.amount > 0 &&
                paymentIntent.amount == paymentIntent.amount.toInt()
            ? paymentIntent.amount.toInt()
            : null,
        paidCurrency: paymentIntent.currency.toUpperCase(),
      );
    } catch (e) {
      AppLogger.logError('StripeService.confirmPaymentIntent', e);
      return StripePaymentResult(
        status: StripeResultStatus.error,
        error: e.toString(),
      );
    }
  }

  // Backend-only flow: client code must not simulate payment fulfillment.
  Future<StripePaymentResult> processPayment({
    required String paymentMethodId,
    required String customerId,
    required double amount,
    required String currency,
    String? description,
  }) async {
    return _unsupportedClientSideFulfillment('Client-side payment processing');
  }

  // Backend-only flow: client code must not simulate subscription fulfillment.
  Future<StripePaymentResult> createSubscription({
    required String paymentMethodId,
    required String customerId,
    required String priceId,
  }) async {
    return _unsupportedClientSideFulfillment(
      'Client-side subscription creation',
    );
  }
}

// Result model for Stripe operations
class StripePaymentResult {
  final StripeResultStatus status;
  final String? paymentMethodId;
  final String? paymentIntentId;
  final int? paidAmountCents;
  final String? paidCurrency;
  final String? subscriptionId;
  final String? last4;
  final String? brand;
  final String? expiryMonth;
  final String? expiryYear;
  final String? error;

  StripePaymentResult({
    required this.status,
    this.paymentMethodId,
    this.paymentIntentId,
    this.paidAmountCents,
    this.paidCurrency,
    this.subscriptionId,
    this.last4,
    this.brand,
    this.expiryMonth,
    this.expiryYear,
    this.error,
  });
}

enum StripeResultStatus { success, error, canceled, processing }
