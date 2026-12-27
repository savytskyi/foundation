import 'package:flutter/material.dart';

class ProfileErrorWidget extends StatelessWidget {
  final String message;

  final VoidCallback onRetry;

  const ProfileErrorWidget({
    super.key,
    required this.message,
    required this.onRetry,
  });

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          const Icon(Icons.error, color: Colors.red, size: 48),
          const SizedBox(height: 16),
          Text(message, style: const TextStyle(fontSize: 16)),
          TextButton(onPressed: onRetry, child: const Text('Retry')),
        ],
      ),
    );
  }
}
