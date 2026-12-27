import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/store/store_bloc.dart';
import 'package:flutter_app/blocs/store/store_event.dart';
import 'package:flutter_app/blocs/store/store_state.dart';
import 'package:flutter_app/widgets/store/state_widgets/store_loading_widget.dart';
import 'package:flutter_app/widgets/store/state_widgets/store_error_widget.dart';
import 'package:flutter_app/widgets/store/state_widgets/store_loaded_widget.dart';
import 'package:flutter_app/widgets/store/state_widgets/store_purchasing_widget.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

class StoreScreen extends StatefulWidget {
  final String userId;

  const StoreScreen({super.key, required this.userId});

  @override
  State<StoreScreen> createState() => _StoreScreenState();
}

class _StoreScreenState extends State<StoreScreen> {
  String? _actionError;

  @override
  void initState() {
    super.initState();
    context.read<StoreBloc>().add(StoreLoadRequested(widget.userId));
  }

  @override
  Widget build(BuildContext context) {
    return BlocConsumer<StoreBloc, StoreState>(
      // After a failed action the data returns at once. Say what went wrong.
      listenWhen: (previous, state) {
        _actionError = previous is StoreError ? previous.message : null;
        return _actionError != null && state is StoreLoaded;
      },
      listener: (context, state) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(_actionError!)));
      },
      builder: (context, state) {
        if (state is StoreLoading) {
          return const StoreLoadingWidget();
        }
        if (state is StoreLoaded) {
          return StoreLoadedWidget(
            state: state,
            onRefresh: () => context.read<StoreBloc>().add(
              StoreRefreshRequested(widget.userId),
            ),
            onPurchase: (productId) => context.read<StoreBloc>().add(
              StorePurchaseRequested(
                productId: productId,
                userId: widget.userId,
              ),
            ),
          );
        }
        if (state is StorePurchasing) {
          return StorePurchasingWidget(state: state);
        }
        if (state is StoreError) {
          return StoreErrorWidget(
            message: state.message,
            onRetry: () => context.read<StoreBloc>().add(
              StoreLoadRequested(widget.userId),
            ),
          );
        }
        return const SizedBox.shrink();
      },
    );
  }
}
