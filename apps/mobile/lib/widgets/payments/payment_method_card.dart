import 'package:flutter/material.dart';
import 'package:flutter_app/models/payment_method_model.dart';

class PaymentMethodCard extends StatelessWidget {
  final PaymentMethod paymentMethod;
  final VoidCallback? onTap;
  final VoidCallback? onDelete;
  final VoidCallback? onSetDefault;

  const PaymentMethodCard({
    super.key,
    required this.paymentMethod,
    this.onTap,
    this.onDelete,
    this.onSetDefault,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      child: ListTile(
        leading: Icon(
          Icons.credit_card,
          color: paymentMethod.isDefault ? Colors.blue : Colors.grey,
        ),
        title: Text('${paymentMethod.brand} •••• ${paymentMethod.last4}'),
        subtitle: paymentMethod.expiryMonth == null
            ? null
            : Text('Expires ${paymentMethod.expiryDate}'),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (paymentMethod.isDefault)
              const Chip(label: Text('Default'), backgroundColor: Colors.blue),
            if (!paymentMethod.isDefault && onSetDefault != null)
              IconButton(
                icon: const Icon(Icons.star_border),
                onPressed: onSetDefault,
                tooltip: 'Set as default',
              ),
            if (onDelete != null)
              IconButton(
                icon: const Icon(Icons.delete),
                onPressed: onDelete,
                tooltip: 'Remove',
              ),
          ],
        ),
        onTap: onTap,
      ),
    );
  }
}
