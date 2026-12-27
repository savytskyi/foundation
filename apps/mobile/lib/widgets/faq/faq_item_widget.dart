import 'package:flutter/material.dart';
import 'package:flutter_app/models/faq_model.dart';

class FAQItemWidget extends StatefulWidget {
  final FAQ faq;

  const FAQItemWidget({super.key, required this.faq});

  @override
  State<FAQItemWidget> createState() => _FAQItemWidgetState();
}

class _FAQItemWidgetState extends State<FAQItemWidget> {
  bool _isExpanded = false;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: InkWell(
        onTap: () {
          setState(() {
            _isExpanded = !_isExpanded;
          });
        },
        borderRadius: BorderRadius.circular(12),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      widget.faq.question,
                      style: theme.textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
                  Icon(
                    _isExpanded ? Icons.expand_less : Icons.expand_more,
                    color: theme.colorScheme.primary,
                  ),
                ],
              ),
              if (_isExpanded) ...[
                const SizedBox(height: 12),
                Text(widget.faq.answer, style: theme.textTheme.bodyMedium),
                if (widget.faq.category != null) ...[
                  const SizedBox(height: 8),
                  Chip(
                    label: Text(
                      widget.faq.category!,
                      style: const TextStyle(fontSize: 12),
                    ),
                    backgroundColor: theme.colorScheme.primaryContainer,
                  ),
                ],
              ],
            ],
          ),
        ),
      ),
    );
  }
}
