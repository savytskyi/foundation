import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_event.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/models/payment_method_model.dart';
import 'package:flutter_app/models/subscription_model.dart';
import 'package:flutter_app/widgets/subscription/state_widgets/subscription_error_widget.dart';
import 'package:flutter_app/widgets/subscription/state_widgets/subscription_loaded_widget.dart';
import 'package:flutter_app/widgets/subscription/state_widgets/subscription_loading_widget.dart';
import 'package:flutter_app/widgets/subscription/state_widgets/subscription_syncing_widget.dart';
import 'package:flutter_app/widgets/subscription/state_widgets/subscription_subscribing_widget.dart';
import 'package:flutter_app/widgets/subscription/state_widgets/subscription_cancelling_widget.dart';
import 'package:flutter_app/widgets/subscription/state_widgets/subscription_payment_loading_widget.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

class BlocSubscriptionsScreen extends StatefulWidget {
  final String userId;

  const BlocSubscriptionsScreen({super.key, required this.userId});

  @override
  State<BlocSubscriptionsScreen> createState() =>
      _BlocSubscriptionsScreenState();
}

class _BlocSubscriptionsScreenState extends State<BlocSubscriptionsScreen> {
  String? _actionError;

  @override
  void initState() {
    super.initState();
    context.read<SubscriptionBloc>().add(
      LoadUserSubscriptionDataEvent(userId: widget.userId),
    );
  }

  void _refreshSubscriptions() {
    context.read<SubscriptionBloc>().add(const SyncSubscriptionsEvent());
  }

  void _restorePurchases() {
    context.read<SubscriptionBloc>().add(
      RestorePurchasesEvent(userId: widget.userId),
    );
  }

  void _subscribeToPlan(String planId, bool useIap, String? paymentMethodId) {
    context.read<SubscriptionBloc>().add(
      SubscribeEvent(
        userId: widget.userId,
        planId: planId,
        paymentMethodId: useIap ? 'iap' : (paymentMethodId ?? ''),
        paymentMethodType: useIap
            ? PaymentMethodType.iap
            : PaymentMethodType.stripe,
      ),
    );
  }

  Future<void> _manage(Subscription subscription) async {
    final bloc = context.read<SubscriptionBloc>();
    if (subscription.provider == 'APPLE') {
      bloc.add(
        HandleAppleSubscriptionCancellationEvent(
          subscriptionId: subscription.id,
        ),
      );
      return;
    }
    if (subscription.provider == 'GOOGLE') {
      bloc.add(
        HandleGoogleSubscriptionCancellationEvent(
          subscriptionId: subscription.id,
        ),
      );
      return;
    }

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Cancel subscription?'),
        content: const Text(
          'You keep access until the end of the period you have paid for.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Keep it'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Cancel subscription'),
          ),
        ],
      ),
    );
    if (confirmed == true && !bloc.isClosed) {
      bloc.add(CancelSubscriptionEvent(subscriptionId: subscription.id));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Subscriptions'),
        actions: [
          BlocBuilder<SubscriptionBloc, SubscriptionState>(
            builder: (context, state) {
              if (state is SubscriptionLoaded || state is SubscriptionSyncing) {
                return IconButton(
                  onPressed: _refreshSubscriptions,
                  icon: const Icon(Icons.refresh),
                  tooltip: 'Refresh subscriptions',
                );
              }
              return const SizedBox.shrink();
            },
          ),
        ],
      ),
      body: BlocConsumer<SubscriptionBloc, SubscriptionState>(
        // After a failed action the data returns at once. Say what went wrong.
        listenWhen: (previous, state) {
          _actionError = previous is SubscriptionError
              ? previous.message
              : null;
          return _actionError != null && state is SubscriptionLoaded;
        },
        listener: (context, state) {
          ScaffoldMessenger.of(
            context,
          ).showSnackBar(SnackBar(content: Text(_actionError!)));
        },
        builder: (context, state) {
          if (state is SubscriptionLoading) {
            return const SubscriptionLoadingWidget();
          }
          if (state is SubscriptionLoaded) {
            return SubscriptionLoadedWidget(
              state: state,
              onRefresh: _refreshSubscriptions,
              onRetry: () => context.read<SubscriptionBloc>().add(
                LoadUserSubscriptionDataEvent(userId: widget.userId),
              ),
              onRestorePurchases: _restorePurchases,
              onSubscribe: _subscribeToPlan,
              onManage: _manage,
            );
          }
          if (state is SubscriptionSyncing) {
            return SubscriptionSyncingWidget(state: state);
          }
          if (state is SubscriptionError) {
            return SubscriptionErrorWidget(
              message: state.message,
              onRetry: () => context.read<SubscriptionBloc>().add(
                LoadUserSubscriptionDataEvent(userId: widget.userId),
              ),
            );
          }
          if (state is SubscriptionSubscribing) {
            return SubscriptionSubscribingWidget(state: state);
          }
          if (state is SubscriptionCancelling) {
            return SubscriptionCancellingWidget(state: state);
          }
          if (state is SubscriptionPaymentLoading) {
            return SubscriptionPaymentLoadingWidget(state: state);
          }
          return const SizedBox.shrink();
        },
      ),
      floatingActionButton: BlocBuilder<SubscriptionBloc, SubscriptionState>(
        builder: (context, state) {
          if (state is SubscriptionLoaded) {
            return FloatingActionButton.extended(
              onPressed: () {
                _restorePurchases();
              },
              icon: const Icon(Icons.restore),
              label: const Text('Restore'),
            );
          }
          return const SizedBox.shrink();
        },
      ),
    );
  }
}
