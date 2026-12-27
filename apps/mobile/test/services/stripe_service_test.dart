import 'package:flutter/foundation.dart'
    show TargetPlatform, debugDefaultTargetPlatformOverride;
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/services/stripe_service.dart';

const _stripeChannel = MethodChannel(
  'flutter.stripe/payments',
  JSONMethodCodec(),
);

class _StripeChannelRecorder {
  _StripeChannelRecorder(this.responses);

  final Map<String, dynamic> responses;
  final List<MethodCall> calls = [];

  Future<dynamic> handle(MethodCall call) async {
    calls.add(call);
    if (!responses.containsKey(call.method)) {
      throw MissingPluginException(
        'No implementation found for method ${call.method}',
      );
    }

    final response = responses[call.method];
    if (response is Exception) {
      throw response;
    }
    return response;
  }

  MethodCall call(String method) {
    return calls.where((call) => call.method == method).single;
  }
}

Map<String, dynamic> _setupIntentResponse({
  String paymentMethodId = 'pm_123',
  String status = 'succeeded',
}) {
  return {
    'setupIntent': {
      'id': 'seti_123',
      'status': status,
      'livemode': false,
      'clientSecret': 'seti_secret',
      'paymentMethodId': paymentMethodId,
      'usage': 'off_session',
      'paymentMethodTypes': ['Card'],
    },
  };
}

Map<String, dynamic> _paymentIntentResponse() {
  return {
    'paymentIntent': {
      'id': 'pi_123',
      'amount': 1299,
      'created': '1710000000',
      'currency': 'USD',
      'status': 'Succeeded',
      'clientSecret': 'pi_secret',
      'livemode': false,
      'paymentMethodId': 'pm_123',
      'captureMethod': 'Automatic',
      'confirmationMethod': 'Automatic',
    },
  };
}

Map<String, dynamic> _stripeErrorResponse(String message) {
  return {
    'error': {
      'declineCode': null,
      'stripeErrorCode': null,
      'code': 'Failed',
      'localizedMessage': message,
      'type': null,
      'message': message,
    },
  };
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('StripeService', () {
    setUp(() {
      StripeService().resetForTests();
    });

    tearDown(() {
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(_stripeChannel, null);
      debugDefaultTargetPlatformOverride = null;
      StripeService().resetForTests();
    });

    test('reports platform availability from the current platform', () {
      final stripeService = StripeService();

      debugDefaultTargetPlatformOverride = TargetPlatform.linux;
      expect(stripeService.isAvailable, isFalse);

      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      expect(stripeService.isAvailable, isTrue);
    });

    test('initialize applies settings on supported platforms', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      final recorder = _StripeChannelRecorder({'initialise': true});
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(_stripeChannel, recorder.handle);
      final stripeService = StripeService();

      final result = await stripeService.initialize('pk_test_123');

      expect(result, isTrue);
      final arguments = recorder.call('initialise').arguments as Map;
      expect(arguments['publishableKey'], 'pk_test_123');
    });

    test('initialize does nothing without a key', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      final recorder = _StripeChannelRecorder({'initialise': true});
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(_stripeChannel, recorder.handle);

      expect(await StripeService().initialize(''), isFalse);
      expect(() => recorder.call('initialise'), throwsStateError);
    });

    test('initialize returns false when settings fail', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      final recorder = _StripeChannelRecorder({
        'initialise': PlatformException(code: 'stripe_failed'),
      });
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(_stripeChannel, recorder.handle);
      final stripeService = StripeService();

      final result = await stripeService.initialize('pk_test_123');

      expect(result, isFalse);
    });

    test('confirmSetupIntent returns error when not initialized', () async {
      final stripeService = StripeService();

      final result = await stripeService.confirmSetupIntent(
        clientSecret: 'seti_secret',
      );

      expect(result.status, StripeResultStatus.error);
      expect(result.error, 'Stripe not initialized');
    });

    test('confirmSetupIntent returns saved payment method id', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      final recorder = _StripeChannelRecorder({
        'initialise': true,
        'confirmSetupIntent': _setupIntentResponse(),
      });
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(_stripeChannel, recorder.handle);
      final stripeService = StripeService();

      expect(await stripeService.initialize('pk_test_123'), isTrue);
      final result = await stripeService.confirmSetupIntent(
        clientSecret: 'seti_secret',
      );

      expect(result.status, StripeResultStatus.success);
      expect(result.paymentMethodId, 'pm_123');

      final arguments = recorder.call('confirmSetupIntent').arguments as Map;
      expect(arguments['setupIntentClientSecret'], 'seti_secret');
      expect(arguments['params'], isA<Map>());
    });

    for (final status in ['processing', 'canceled']) {
      test(
        'confirmSetupIntent rejects $status despite a payment method',
        () async {
          debugDefaultTargetPlatformOverride = TargetPlatform.android;
          final recorder = _StripeChannelRecorder({
            'initialise': true,
            'confirmSetupIntent': _setupIntentResponse(status: status),
          });
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
              .setMockMethodCallHandler(_stripeChannel, recorder.handle);
          final stripeService = StripeService();
          expect(await stripeService.initialize('pk_test_123'), isTrue);
          final result = await stripeService.confirmSetupIntent(
            clientSecret: 'seti_secret',
          );
          expect(result.status, StripeResultStatus.error);
          expect(result.paymentMethodId, isNull);
        },
      );
    }

    test('confirmSetupIntent rejects empty payment method ids', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      final recorder = _StripeChannelRecorder({
        'initialise': true,
        'confirmSetupIntent': _setupIntentResponse(paymentMethodId: ' '),
      });
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(_stripeChannel, recorder.handle);
      final stripeService = StripeService();

      expect(await stripeService.initialize('pk_test_123'), isTrue);
      final result = await stripeService.confirmSetupIntent(
        clientSecret: 'seti_secret',
      );

      expect(result.status, StripeResultStatus.error);
      expect(
        result.error,
        'Setup intent confirmation did not return a payment method',
      );
    });

    test('confirmSetupIntent returns Stripe failures as errors', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      final recorder = _StripeChannelRecorder({
        'initialise': true,
        'confirmSetupIntent': _stripeErrorResponse('card declined'),
      });
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(_stripeChannel, recorder.handle);
      final stripeService = StripeService();

      expect(await stripeService.initialize('pk_test_123'), isTrue);
      final result = await stripeService.confirmSetupIntent(
        clientSecret: 'seti_secret',
      );

      expect(result.status, StripeResultStatus.error);
      expect(result.error, contains('card declined'));
    });

    test('createPaymentMethod rejects raw card collection', () async {
      final stripeService = StripeService();

      final result = await stripeService.createPaymentMethod(
        number: '4242424242424242',
        expiryMonth: '12',
        expiryYear: '2030',
        cvc: '123',
      );

      expect(result.status, StripeResultStatus.error);
      expect(result.error, contains('backend Stripe flow'));
    });

    test('collectCardDetails rejects standalone card collection', () async {
      final stripeService = StripeService();

      final result = await stripeService.collectCardDetails(FakeBuildContext());

      expect(result.status, StripeResultStatus.error);
      expect(result.error, contains('backend Stripe flow'));
    });

    test('processPayment never simulates successful fulfillment', () async {
      final stripeService = StripeService();

      final result = await stripeService.processPayment(
        paymentMethodId: 'pm_123',
        customerId: 'cus_123',
        amount: 9.99,
        currency: 'USD',
      );

      expect(result.status, StripeResultStatus.error);
      expect(result.paymentIntentId, isNull);
      expect(result.error, contains('backend Stripe flow'));
    });

    test('createSubscription never simulates successful fulfillment', () async {
      final stripeService = StripeService();

      final result = await stripeService.createSubscription(
        paymentMethodId: 'pm_123',
        customerId: 'cus_123',
        priceId: 'price_123',
      );

      expect(result.status, StripeResultStatus.error);
      expect(result.subscriptionId, isNull);
      expect(result.error, contains('backend Stripe flow'));
    });

    test('confirmPaymentIntent returns error when not initialized', () async {
      final stripeService = StripeService();

      final result = await stripeService.confirmPaymentIntent(
        clientSecret: 'pi_secret_123',
        paymentMethodId: 'pm_123',
      );

      expect(result.status, StripeResultStatus.error);
      expect(result.error, 'Stripe not initialized');
    });

    test('confirmPaymentIntent returns payment intent id', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      final recorder = _StripeChannelRecorder({
        'initialise': true,
        'confirmPayment': _paymentIntentResponse(),
      });
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(_stripeChannel, recorder.handle);
      final stripeService = StripeService();

      expect(await stripeService.initialize('pk_test_123'), isTrue);
      final result = await stripeService.confirmPaymentIntent(
        clientSecret: 'pi_secret',
        paymentMethodId: 'pm_123',
      );

      expect(result.status, StripeResultStatus.success);
      expect(result.paymentIntentId, 'pi_123');

      final arguments = recorder.call('confirmPayment').arguments as Map;
      expect(arguments['paymentIntentClientSecret'], 'pi_secret');
      expect(arguments['params'], isA<Map>());
    });

    test('confirmPaymentIntent returns Stripe failures as errors', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      final recorder = _StripeChannelRecorder({
        'initialise': true,
        'confirmPayment': _stripeErrorResponse('authentication required'),
      });
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(_stripeChannel, recorder.handle);
      final stripeService = StripeService();

      expect(await stripeService.initialize('pk_test_123'), isTrue);
      final result = await stripeService.confirmPaymentIntent(
        clientSecret: 'pi_secret',
        paymentMethodId: 'pm_123',
      );

      expect(result.status, StripeResultStatus.error);
      expect(result.error, contains('authentication required'));
    });
  });
}

class FakeBuildContext implements BuildContext {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}
