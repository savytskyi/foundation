import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/widgets/payments/payment_method_card.dart';
import 'package:flutter_app/widgets/payments/state_widgets/payment_list_error_widget.dart';
import 'package:flutter_app/widgets/payments/state_widgets/payment_list_empty_widget.dart';
import 'package:flutter_app/widgets/payments/state_widgets/payment_list_loading_widget.dart';
import 'package:flutter_app/widgets/payments/state_widgets/payment_list_loaded_widget.dart';
import 'package:flutter_app/widgets/payments/state_widgets/payment_stripe_not_available_widget.dart';
import 'package:go_router/go_router.dart';

PaymentMethod _paymentMethod({
  required String id,
  required String brand,
  required String last4,
  bool isDefault = false,
}) {
  return PaymentMethod(
    id: id,
    userId: 'user-1',
    brand: brand,
    last4: last4,
    expiryMonth: '12',
    expiryYear: '2030',
    isDefault: isDefault,
    stripePaymentMethodId: 'stripe_$id',
  );
}

Widget _wrap(Widget child) {
  return MaterialApp(home: child);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('PaymentMethodCard exposes default, remove, and tap actions', (
    tester,
  ) async {
    var tapped = false;
    var removed = false;

    await tester.pumpWidget(
      _wrap(
        Scaffold(
          body: PaymentMethodCard(
            paymentMethod: _paymentMethod(
              id: 'pm-1',
              brand: 'Visa',
              last4: '4242',
              isDefault: true,
            ),
            onTap: () {
              tapped = true;
            },
            onDelete: () {
              removed = true;
            },
          ),
        ),
      ),
    );

    expect(find.text('Visa •••• 4242'), findsOneWidget);
    expect(find.text('Expires 12/2030'), findsOneWidget);
    expect(find.text('Default'), findsOneWidget);
    expect(find.byTooltip('Set as default'), findsNothing);

    await tester.tap(find.text('Visa •••• 4242'));
    await tester.pump();
    await tester.tap(find.byTooltip('Remove'));
    await tester.pump();

    expect(tapped, isTrue);
    expect(removed, isTrue);
  });

  testWidgets('PaymentListLoadedWidget routes card actions by id', (
    tester,
  ) async {
    String? removedId;
    String? defaultId;

    await tester.pumpWidget(
      _wrap(
        Scaffold(
          body: PaymentListLoadedWidget(
            state: SubscriptionLoaded(
              paymentMethods: [
                _paymentMethod(
                  id: 'pm-default',
                  brand: 'Visa',
                  last4: '1111',
                  isDefault: true,
                ),
                _paymentMethod(
                  id: 'pm-secondary',
                  brand: 'Mastercard',
                  last4: '2222',
                ),
              ],
            ),
            onRemove: (paymentMethodId) {
              removedId = paymentMethodId;
            },
            onSetDefault: (paymentMethodId) {
              defaultId = paymentMethodId;
            },
          ),
        ),
      ),
    );

    expect(find.text('Visa •••• 1111'), findsOneWidget);
    expect(find.text('Mastercard •••• 2222'), findsOneWidget);
    expect(find.text('Default'), findsOneWidget);

    await tester.tap(find.text('Visa •••• 1111'));
    await tester.pump();
    expect(tester.takeException(), isNull);

    await tester.tap(find.byTooltip('Set as default'));
    await tester.pump();
    await tester.tap(find.byTooltip('Remove').last);
    await tester.pump();

    expect(defaultId, 'pm-secondary');
    expect(removedId, 'pm-secondary');
  });

  testWidgets('PaymentListLoadedWidget shows empty state for no methods', (
    tester,
  ) async {
    await tester.pumpWidget(
      _wrap(
        const Scaffold(
          body: PaymentListLoadedWidget(state: SubscriptionLoaded()),
        ),
      ),
    );

    expect(find.text('No Payment Methods'), findsOneWidget);
  });

  testWidgets('PaymentListEmptyWidget routes users to add a payment method', (
    tester,
  ) async {
    final router = GoRouter(
      initialLocation: '/home/payments',
      routes: [
        GoRoute(
          path: '/home/payments',
          builder: (context, state) =>
              const Scaffold(body: PaymentListEmptyWidget()),
        ),
        GoRoute(
          path: '/home/payments/add',
          builder: (context, state) => const Scaffold(body: Text('Add card')),
        ),
      ],
    );
    addTearDown(router.dispose);

    await tester.pumpWidget(MaterialApp.router(routerConfig: router));

    await tester.tap(find.text('Add Payment Method'));
    await tester.pumpAndSettle();

    expect(find.text('Add card'), findsOneWidget);
  });

  testWidgets('PaymentListErrorWidget retries only when callback exists', (
    tester,
  ) async {
    var retried = false;

    await tester.pumpWidget(
      _wrap(
        PaymentListErrorWidget(
          message: 'Cards failed to load',
          onRetry: () {
            retried = true;
          },
        ),
      ),
    );

    expect(find.text('Cards failed to load'), findsOneWidget);

    await tester.tap(find.text('Try Again'));
    await tester.pump();

    expect(retried, isTrue);

    await tester.pumpWidget(
      _wrap(const PaymentListErrorWidget(message: 'Still unavailable')),
    );

    expect(find.text('Try Again'), findsNothing);
  });

  testWidgets('payment list loading and unavailable states render guidance', (
    tester,
  ) async {
    await tester.pumpWidget(_wrap(const PaymentListLoadingWidget()));

    expect(find.text('Payment Methods'), findsOneWidget);
    expect(find.text('Loading payment methods...'), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);

    await tester.pumpWidget(_wrap(const PaymentStripeNotAvailableWidget()));

    expect(find.text('Not Available'), findsOneWidget);
    expect(
      find.text(
        'Payment methods management is not available on this platform. Please use in-app purchases for subscriptions.',
      ),
      findsOneWidget,
    );
    expect(find.byIcon(Icons.credit_card_off), findsOneWidget);
  });
}
