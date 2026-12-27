import 'package:flutter/material.dart';
import 'package:flutter_app/widgets/common/custom_button.dart';
import 'package:go_router/go_router.dart';

class PaymentListEmptyWidget extends StatelessWidget {
  final bool canAdd;

  const PaymentListEmptyWidget({super.key, this.canAdd = true});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              Icons.credit_card_outlined,
              size: 80,
              color: theme.colorScheme.primary.withValues(alpha: 0.5),
            ),
            const SizedBox(height: 24),
            Text(
              'No Payment Methods',
              style: theme.textTheme.headlineSmall,
              textAlign: TextAlign.center,
            ),
            if (canAdd) ...[
              const SizedBox(height: 16),
              Text(
                'Add a payment method to subscribe to our plans.',
                style: theme.textTheme.bodyLarge,
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 32),
              CustomButton(
                text: 'Add Payment Method',
                onPressed: () => context.go('/home/payments/add'),
                icon: Icons.add,
              ),
            ],
          ],
        ),
      ),
    );
  }
}
