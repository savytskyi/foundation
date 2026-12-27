import 'package:flutter/material.dart';

/// Utility class for standardized error and success message handling
class ErrorHandler {
  /// Show an error message using SnackBar
  ///
  /// [context] - BuildContext for showing the SnackBar
  /// [message] - Error message to display
  /// [duration] - Optional duration (defaults to 4 seconds for errors)
  static void showError(
    BuildContext context,
    String message, {
    Duration duration = const Duration(seconds: 4),
  }) {
    if (!context.mounted) return;

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: Theme.of(context).colorScheme.error,
        duration: duration,
      ),
    );
  }

  /// Show a success message using SnackBar
  ///
  /// [context] - BuildContext for showing the SnackBar
  /// [message] - Success message to display
  /// [duration] - Optional duration (defaults to 3 seconds for success)
  static void showSuccess(
    BuildContext context,
    String message, {
    Duration duration = const Duration(seconds: 3),
  }) {
    if (!context.mounted) return;

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: Colors.green,
        duration: duration,
      ),
    );
  }

  /// Show an informational message using SnackBar
  ///
  /// [context] - BuildContext for showing the SnackBar
  /// [message] - Information message to display
  /// [duration] - Optional duration (defaults to 3 seconds)
  static void showInfo(
    BuildContext context,
    String message, {
    Duration duration = const Duration(seconds: 3),
  }) {
    if (!context.mounted) return;

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: Theme.of(context).colorScheme.primaryContainer,
        duration: duration,
      ),
    );
  }
}
