import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/widgets/payments/payment_method_card.dart';
import 'package:flutter_app/widgets/payments/state_widgets/payment_list_empty_widget.dart';

class PaymentListLoadedWidget extends StatelessWidget {
  final SubscriptionLoaded state;
  final Function(String paymentMethodId)? onRemove;
  final Function(String paymentMethodId)? onSetDefault;

  const PaymentListLoadedWidget({
    super.key,
    required this.state,
    this.onRemove,
    this.onSetDefault,
  });

  @override
  Widget build(BuildContext context) {
    if (state.paymentMethods.isEmpty) {
      return PaymentListEmptyWidget(canAdd: state.isStripeAvailable);
    }

    return ListView.builder(
      padding: const EdgeInsets.all(16),
      itemCount: state.paymentMethods.length,
      itemBuilder: (context, index) {
        final paymentMethod = state.paymentMethods[index];
        return Padding(
          padding: const EdgeInsets.only(bottom: 16),
          child: PaymentMethodCard(
            paymentMethod: paymentMethod,
            onTap: () {
              // View payment method details (optional)
            },
            onDelete: onRemove != null
                ? () => onRemove!(paymentMethod.id)
                : null,
            onSetDefault: paymentMethod.isDefault
                ? null
                : (onSetDefault != null
                      ? () => onSetDefault!(paymentMethod.id)
                      : null),
          ),
        );
      },
    );
  }
}
