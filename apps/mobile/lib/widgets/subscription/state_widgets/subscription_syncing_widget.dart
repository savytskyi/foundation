import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/widgets/subscription/state_widgets/subscription_loaded_widget.dart';

class SubscriptionSyncingWidget extends StatelessWidget {
  final SubscriptionSyncing state;

  const SubscriptionSyncingWidget({super.key, required this.state});

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        // Show the previous state in the background
        SubscriptionLoadedWidget(state: state.previousState),

        // Overlay with sync indicator
        Positioned(
          top: 16,
          left: 16,
          right: 16,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            decoration: BoxDecoration(
              color: Colors.blue.shade100,
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: Colors.blue.shade300),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    valueColor: AlwaysStoppedAnimation<Color>(
                      Colors.blue.shade700,
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Text(
                  'Syncing subscriptions...',
                  style: TextStyle(
                    color: Colors.blue.shade700,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
