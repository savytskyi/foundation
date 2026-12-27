import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/subscription/subscription_state.dart';
import 'package:flutter_app/widgets/subscription/state_widgets/subscription_loaded_widget.dart';

class SubscriptionSubscribingWidget extends StatelessWidget {
  final SubscriptionSubscribing state;

  const SubscriptionSubscribingWidget({super.key, required this.state});

  @override
  Widget build(BuildContext context) {
    if (state.previousState != null) {
      return Stack(
        children: [
          SubscriptionLoadedWidget(state: state.previousState!),
          const Center(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                CircularProgressIndicator(),
                SizedBox(height: 16),
                Text(
                  'Processing subscription...',
                  style: TextStyle(fontSize: 16, color: Colors.grey),
                ),
              ],
            ),
          ),
        ],
      );
    }

    return const Center(
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          CircularProgressIndicator(),
          SizedBox(height: 16),
          Text(
            'Processing subscription...',
            style: TextStyle(fontSize: 16, color: Colors.grey),
          ),
        ],
      ),
    );
  }
}
