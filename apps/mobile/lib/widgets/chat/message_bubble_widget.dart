// lib/widgets/chat/message_bubble.dart
import 'package:flutter/material.dart';
import 'package:flutter_app/models/message_model.dart' show Message;
import 'package:intl/intl.dart';

class MessageBubble extends StatelessWidget {
  final Message message;
  final bool isCurrentUser;
  final VoidCallback? onTap;

  const MessageBubble({
    super.key,
    required this.message,
    required this.isCurrentUser,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final timeFormat = DateFormat('h:mm a');

    return Column(
      crossAxisAlignment: isCurrentUser
          ? CrossAxisAlignment.end
          : CrossAxisAlignment.start,
      children: [
        GestureDetector(
          onTap: onTap,
          child: Container(
            margin: const EdgeInsets.symmetric(vertical: 4.0),
            padding: const EdgeInsets.all(12.0),
            decoration: BoxDecoration(
              color: isCurrentUser
                  ? theme.colorScheme.primary
                  : (theme.brightness == Brightness.light
                        ? Colors.grey.shade200
                        : Colors.grey.shade800),
              borderRadius: BorderRadius.circular(16.0).copyWith(
                bottomRight: isCurrentUser ? const Radius.circular(0) : null,
                bottomLeft: !isCurrentUser ? const Radius.circular(0) : null,
              ),
            ),
            constraints: BoxConstraints(
              maxWidth: MediaQuery.of(context).size.width * 0.75,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  message.content,
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: isCurrentUser
                        ? Colors.white
                        : theme.textTheme.bodyMedium?.color,
                  ),
                ),
                const SizedBox(height: 4.0),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: [
                    Text(
                      timeFormat.format(message.timestamp.toLocal()),
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: isCurrentUser
                            ? Colors.white.withValues(alpha: 0.7)
                            : Colors.grey,
                        fontSize: 10.0,
                      ),
                    ),
                    if (isCurrentUser) ...[
                      const SizedBox(width: 4.0),
                      Icon(
                        message.isRead ? Icons.done_all : Icons.done,
                        size: 14.0,
                        color: message.isRead
                            ? Colors.white
                            : Colors.white.withValues(alpha: 0.7),
                      ),
                    ],
                  ],
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
