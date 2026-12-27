import 'package:flutter_app/repositories/subscription_repository.dart'
    show SubscriptionResource;
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_event.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/widgets/payments/state_widgets/payment_list_loading_widget.dart';
import 'package:flutter_app/widgets/payments/state_widgets/payment_list_error_widget.dart';
import 'package:flutter_app/widgets/payments/state_widgets/payment_list_loaded_widget.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

class PaymentsListScreen extends StatefulWidget {
  const PaymentsListScreen({super.key});

  @override
  State<PaymentsListScreen> createState() => _PaymentsListScreenState();
}

class _PaymentsListScreenState extends State<PaymentsListScreen> {
  @override
  void initState() {
    super.initState();
    final authState = context.read<AuthBloc>().state;
    if (authState is AuthAuthenticated) {
      context.read<SubscriptionBloc>().add(
        LoadUserSubscriptionDataEvent(userId: authState.user.id),
      );
    }
  }

  void _showRemoveConfirmation(String paymentMethodId) {
    showDialog(
      context: context,
      builder: (BuildContext context) {
        return AlertDialog(
          title: const Text('Remove Payment Method'),
          content: const Text(
            'Are you sure you want to remove this payment method?',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(context).pop(),
              child: const Text('Cancel'),
            ),
            TextButton(
              onPressed: () {
                Navigator.of(context).pop();
                context.read<SubscriptionBloc>().add(
                  RemovePaymentMethodEvent(paymentMethodId: paymentMethodId),
                );
              },
              child: const Text('Remove'),
            ),
          ],
        );
      },
    );
  }

  void _setDefaultPaymentMethod(String paymentMethodId) {
    context.read<SubscriptionBloc>().add(
      SetDefaultPaymentMethodEvent(paymentMethodId: paymentMethodId),
    );
  }

  @override
  Widget build(BuildContext context) {
    return BlocConsumer<SubscriptionBloc, SubscriptionState>(
      listener: (context, state) {
        if (state is SubscriptionError) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(state.message),
              backgroundColor: Theme.of(context).colorScheme.error,
            ),
          );
        } else if (state is SubscriptionLoaded) {
          // Payment methods loaded successfully
          // Success messages can be handled by the BloC if needed
        }
      },
      builder: (context, subscriptionState) {
        return _buildStateWidget(subscriptionState);
      },
    );
  }

  Widget _buildStateWidget(SubscriptionState state) {
    // Handle different states
    if (state is SubscriptionLoading || state is SubscriptionPaymentLoading) {
      return const PaymentListLoadingWidget();
    }
    if (state is SubscriptionLoaded) {
      final error = state.errors[SubscriptionResource.paymentMethods];
      if (error != null) {
        return PaymentListErrorWidget(
          message: error,
          onRetry: _loadPaymentMethods,
        );
      }
      if (!state.isReady(SubscriptionResource.paymentMethods)) {
        return const PaymentListLoadingWidget();
      }
      return Scaffold(
        appBar: AppBar(title: const Text('Payment Methods')),
        body: Column(
          children: [
            if (!state.isStripeAvailable)
              const Padding(
                padding: EdgeInsets.all(16),
                child: Text('Adding cards is unavailable for this deployment.'),
              ),
            Expanded(
              child: PaymentListLoadedWidget(
                state: state,
                onRemove: _showRemoveConfirmation,
                onSetDefault: _setDefaultPaymentMethod,
              ),
            ),
          ],
        ),
        floatingActionButton: !state.isStripeAvailable
            ? null
            : FloatingActionButton.extended(
                onPressed: () => context.go('/home/payments/add'),
                icon: const Icon(Icons.add),
                label: const Text('Add Payment Method'),
              ),
      );
    }
    if (state is SubscriptionError) {
      return PaymentListErrorWidget(
        message: state.message,
        onRetry: _loadPaymentMethods,
      );
    }
    return const PaymentListLoadingWidget();
  }

  void _loadPaymentMethods() {
    final authState = context.read<AuthBloc>().state;
    if (authState is AuthAuthenticated) {
      context.read<SubscriptionBloc>().add(
        LoadUserSubscriptionDataEvent(userId: authState.user.id),
      );
    }
  }
}
