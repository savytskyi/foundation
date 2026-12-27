import 'package:flutter/material.dart';
import 'package:flutter_app/widgets/common/custom_loading_indicator.dart';

class SubscriptionLoadingWidget extends StatelessWidget {
  const SubscriptionLoadingWidget({super.key});

  @override
  Widget build(BuildContext context) {
    return const Center(
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          CustomLoadingIndicator(),
          SizedBox(height: 16),
          Text(
            'Loading subscriptions...',
            style: TextStyle(fontSize: 16, color: Colors.grey),
          ),
        ],
      ),
    );
  }
}
