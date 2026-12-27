import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/store/store_state.dart';
import 'package:flutter_app/widgets/store/state_widgets/store_loaded_widget.dart';

class StorePurchasingWidget extends StatelessWidget {
  final StorePurchasing state;

  const StorePurchasingWidget({super.key, required this.state});

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        // Show the previous state in the background
        StoreLoadedWidget(
          state: StoreLoaded(
            products: state.products,
            userCredits: state.userCredits,
            hasPremiumPack: state.hasPremiumPack,
          ),
          onRefresh: () {}, // coverage:ignore-line
          onPurchase: (_) {}, // coverage:ignore-line
        ),

        // Overlay with purchasing indicator
        Positioned.fill(
          child: Container(
            color: Colors.black.withValues(alpha: 0.5),
            child: const Center(child: CircularProgressIndicator()),
          ),
        ),
      ],
    );
  }
}
