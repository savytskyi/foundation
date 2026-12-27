// lib/screens/subscription/add_payment_screen.dart
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_event.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/widgets/common/custom_button.dart';
import 'package:flutter_app/widgets/common/custom_loading_indicator.dart';
import 'package:flutter_app/widgets/subscription/state_widgets/subscription_error_widget.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_stripe/flutter_stripe.dart'
    show CardField, CardFieldInputDetails;
import 'package:go_router/go_router.dart';

class AddPaymentScreen extends StatefulWidget {
  const AddPaymentScreen({super.key});

  @override
  State<AddPaymentScreen> createState() => _AddPaymentScreenState();
}

class _AddPaymentScreenState extends State<AddPaymentScreen> {
  bool _isDefault = true;
  bool _isAddingPaymentMethod = false;
  bool _retryCardAttachment = false;
  CardFieldInputDetails? _cardDetails;

  @override
  void initState() {
    super.initState();
    _loadSubscriptionDataIfNeeded();
  }

  void _loadSubscriptionDataIfNeeded() {
    final subscriptionState = context.read<SubscriptionBloc>().state;
    if (_loadedStateFor(subscriptionState) != null ||
        subscriptionState is SubscriptionLoading) {
      return;
    }

    final authState = context.read<AuthBloc>().state;
    if (authState is AuthAuthenticated) {
      context.read<SubscriptionBloc>().add(
        LoadUserSubscriptionDataEvent(userId: authState.user.id),
      );
    }
  }

  // Add a payment method using Stripe's UI
  void _addPaymentMethodWithStripeUI() {
    if (!_retryCardAttachment && _cardDetails?.complete != true) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: const Text('Please enter complete card details'),
          backgroundColor: Theme.of(context).colorScheme.error,
        ),
      );
      return;
    }

    // Hide keyboard
    FocusScope.of(context).unfocus();

    final authState = context.read<AuthBloc>().state;
    if (authState is AuthAuthenticated) {
      _isAddingPaymentMethod = true;
      context.read<SubscriptionBloc>().add(
        AddPaymentMethodWithUIEvent(
          userId: authState.user.id,
          isDefault: _isDefault,
          reuseConfirmedCard: _retryCardAttachment,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return BlocConsumer<SubscriptionBloc, SubscriptionState>(
      listener: (context, state) {
        if (state is SubscriptionError) {
          if (_isAddingPaymentMethod) {
            setState(() => _retryCardAttachment = state.retryCardAttachment);
          }
          _isAddingPaymentMethod = false;
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(state.message),
              backgroundColor: Theme.of(context).colorScheme.error,
            ),
          );
        } else if (state is SubscriptionLoaded && _isAddingPaymentMethod) {
          _isAddingPaymentMethod = false;
          // Payment method was added successfully
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Payment method added successfully')),
          );
          context.go('/home/payments');
        }
      },
      builder: (context, subscriptionState) {
        return _buildStateWidget(subscriptionState);
      },
    );
  }

  Widget _buildStateWidget(SubscriptionState subscriptionState) {
    final loadedState = _loadedStateFor(subscriptionState);
    final isStripeAvailable = loadedState?.isStripeAvailable ?? false;
    final isLoading =
        subscriptionState is SubscriptionLoading ||
        subscriptionState is SubscriptionPaymentLoading;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Add Payment Method'),
        actions: const [],
      ),
      body: Stack(
        children: [
          SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: subscriptionState is SubscriptionError
                ? SubscriptionErrorWidget(
                    message: subscriptionState.message,
                    onRetry: _loadSubscriptionDataIfNeeded,
                  )
                : _buildFormWidget(
                    isStripeAvailable: isStripeAvailable,
                    isStateReady: loadedState != null,
                  ),
          ),

          // Show loading overlay when loading
          if (isLoading) const CustomLoadingIndicator(overlay: true),
        ],
      ),
    );
  }

  SubscriptionLoaded? _loadedStateFor(SubscriptionState state) {
    if (state is SubscriptionLoaded) return state;
    if (state is SubscriptionPaymentLoading) return state.previousState;
    if (state is SubscriptionSyncing) return state.previousState;
    if (state is SubscriptionSubscribing) return state.previousState;
    if (state is SubscriptionCancelling) return state.previousState;
    return null;
  }

  Widget _buildFormWidget({
    required bool isStripeAvailable,
    required bool isStateReady,
  }) {
    if (!isStateReady) {
      return const Center(child: Text('Loading payment options...'));
    }

    if (!isStripeAvailable) {
      return Card(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Card payments are not available on this platform.',
                style: Theme.of(context).textTheme.titleMedium,
              ),
              const SizedBox(height: 8),
              const Text(
                'Use the platform store purchase flow when available.',
              ),
            ],
          ),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (_retryCardAttachment)
          const Text('Your card was verified. Retry saving it to your account.')
        else
          Card(
            margin: const EdgeInsets.only(bottom: 24),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Secure Card Payment',
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'Card details are collected by Stripe and are never handled by the app.',
                    style: Theme.of(context).textTheme.bodyMedium,
                  ),
                  const SizedBox(height: 16),
                  const Icon(Icons.lock, color: Colors.green),
                  CardField(
                    decoration: const InputDecoration(
                      border: OutlineInputBorder(),
                      labelText: 'Card details',
                    ),
                    onCardChanged: (card) {
                      setState(() {
                        _cardDetails = card;
                      });
                    },
                  ),
                ],
              ),
            ),
          ),

        // Default payment method checkbox
        MergeSemantics(
          child: Row(
            children: [
              Checkbox(
                value: _isDefault,
                onChanged: (value) {
                  setState(() {
                    _isDefault = value ?? false;
                  });
                },
              ),
              const Expanded(child: Text('Set as default payment method')),
            ],
          ),
        ),

        const SizedBox(height: 24),

        CustomButton(
          text: _retryCardAttachment
              ? 'Retry saving card'
              : 'Add Payment Method',
          onPressed: _retryCardAttachment || _cardDetails?.complete == true
              ? _addPaymentMethodWithStripeUI
              : null,
          icon: Icons.credit_card,
        ),
      ],
    );
  }
}
