import 'package:flutter/material.dart';

class ChatInput extends StatefulWidget {
  /// Returns whether the message was sent. If not, it stays in the field.
  final Future<bool> Function(String message) onSendMessage;
  final bool isLoading;
  final VoidCallback? onAttach;

  const ChatInput({
    super.key,
    required this.onSendMessage,
    this.isLoading = false,
    this.onAttach,
  });

  @override
  State<ChatInput> createState() => _ChatInputState();
}

class _ChatInputState extends State<ChatInput> {
  final TextEditingController _controller = TextEditingController();
  bool _canSend = false;

  @override
  void initState() {
    super.initState();
    _controller.addListener(_updateSendButton);
  }

  @override
  void dispose() {
    _controller.removeListener(_updateSendButton);
    _controller.dispose();
    super.dispose();
  }

  void _updateSendButton() {
    setState(() {
      _canSend = _controller.text.trim().isNotEmpty;
    });
  }

  Future<void> _handleSend() async {
    if (!_canSend || widget.isLoading) return;
    final text = _controller.text;
    _controller.clear();
    final wasSent = await widget.onSendMessage(text.trim());
    // Unless something new was typed meanwhile.
    if (!wasSent && mounted && _controller.text.isEmpty) {
      _controller.text = text;
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8.0, vertical: 8.0),
      decoration: BoxDecoration(
        color: theme.cardColor,
        boxShadow: [
          BoxShadow(
            offset: const Offset(0, -2),
            blurRadius: 4.0,
            color: Colors.black.withValues(alpha: 0.1),
          ),
        ],
      ),
      child: Row(
        children: [
          IconButton(
            icon: const Icon(Icons.attach_file),
            tooltip: widget.onAttach != null
                ? 'Add attachment'
                : 'Attachments not available',
            onPressed: widget.onAttach,
          ),

          // Text input field
          Expanded(
            child: TextField(
              controller: _controller,
              decoration: InputDecoration(
                hintText: 'Type a message...',
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(24.0),
                  borderSide: BorderSide.none,
                ),
                filled: true,
                fillColor: theme.brightness == Brightness.light
                    ? Colors.grey.shade100
                    : Colors.grey.shade800,
                contentPadding: const EdgeInsets.symmetric(
                  horizontal: 16.0,
                  vertical: 10.0,
                ),
              ),
              textCapitalization: TextCapitalization.sentences,
              keyboardType: TextInputType.multiline,
              maxLines: 5,
              minLines: 1,
              onSubmitted: _canSend ? (_) => _handleSend() : null,
            ),
          ),

          // Send button
          IconButton(
            icon: widget.isLoading
                ? const SizedBox(
                    width: 24.0,
                    height: 24.0,
                    child: CircularProgressIndicator(strokeWidth: 2.0),
                  )
                : Icon(
                    Icons.send,
                    color: _canSend ? theme.colorScheme.primary : Colors.grey,
                  ),
            tooltip: 'Send message',
            onPressed: _canSend ? _handleSend : null,
          ),
        ],
      ),
    );
  }
}
