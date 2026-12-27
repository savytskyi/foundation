// lib/widgets/common/loading_indicator.dart
import 'package:flutter/material.dart';

class CustomLoadingIndicator extends StatelessWidget {
  final String? message;
  final bool overlay;
  final Color? color;

  const CustomLoadingIndicator({
    super.key,
    this.message,
    this.overlay = false,
    this.color,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final indicatorColor = color ?? theme.colorScheme.primary;

    final loadingWidget = Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          CircularProgressIndicator(
            valueColor: AlwaysStoppedAnimation<Color>(indicatorColor),
          ),
          if (message != null)
            Padding(
              padding: const EdgeInsets.only(top: 16.0),
              child: Text(
                message!,
                style: theme.textTheme.bodyMedium,
                textAlign: TextAlign.center,
              ),
            ),
        ],
      ),
    );

    if (overlay) {
      return Container(
        color: Colors.black.withValues(alpha: 0.5),
        child: loadingWidget,
      );
    }

    return loadingWidget;
  }
}
