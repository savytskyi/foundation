import 'package:flutter/material.dart';
import 'package:flutter_app/utils/navigation.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/support/support_bloc.dart';
import 'package:flutter_app/blocs/support/support_event.dart';
import 'package:flutter_app/blocs/support/support_state.dart';
import 'package:flutter_app/utils/validators.dart';
import 'package:flutter_app/widgets/common/custom_app_bar.dart';
import 'package:flutter_app/widgets/common/custom_button.dart';
import 'package:flutter_app/widgets/common/custom_textfield.dart'
    show CustomTextField;
import 'package:flutter_bloc/flutter_bloc.dart';

class SupportScreen extends StatefulWidget {
  final bool isBugReport;

  const SupportScreen({super.key, required this.isBugReport});

  @override
  State<SupportScreen> createState() => _SupportScreenState();
}

class _SupportScreenState extends State<SupportScreen> {
  final _formKey = GlobalKey<FormState>();
  final _titleController = TextEditingController();
  final _emailController = TextEditingController();
  final _descriptionController = TextEditingController();

  @override
  void initState() {
    super.initState();
    final authState = context.read<AuthBloc>().state;
    if (authState is AuthAuthenticated && authState.user.email != null) {
      _emailController.text = authState.user.email!;
    }
  }

  @override
  void dispose() {
    _titleController.dispose();
    _emailController.dispose();
    _descriptionController.dispose();
    super.dispose();
  }

  void _submitRequest() {
    if (!_formKey.currentState!.validate()) return;

    final email = _emailController.text.trim();
    context.read<SupportBloc>().add(
      SubmitSupportRequestEvent(
        title: _titleController.text.trim(),
        email: email.isNotEmpty ? email : null,
        description: _descriptionController.text.trim(),
        isBugReport: widget.isBugReport,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return BlocConsumer<SupportBloc, SupportState>(
      listener: (context, state) {
        if (state is SupportSubmitted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(state.message),
              backgroundColor: Colors.green,
            ),
          );
          goBack(context);
        } else if (state is SupportError) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(state.message),
              backgroundColor: Theme.of(context).colorScheme.error,
            ),
          );
        }
      },
      builder: (context, state) {
        final isSubmitting = state is SupportSubmitting;
        return Scaffold(
          appBar: CustomAppBar(
            title: widget.isBugReport ? 'Report a Bug' : 'Contact Support',
          ),
          body: SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: Form(
              key: _formKey,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    widget.isBugReport
                        ? 'Found a bug? Let us know so we can fix it!'
                        : 'Need help? We\'re here to assist you.',
                    style: Theme.of(context).textTheme.bodyLarge,
                  ),
                  const SizedBox(height: 24),

                  // Title
                  CustomTextField(
                    controller: _titleController,
                    label: widget.isBugReport ? 'Bug Title' : 'Subject',
                    prefixIcon: Icons.title,
                    validator: (value) {
                      final length = value?.trim().length ?? 0;
                      if (length == 0) {
                        return 'Please enter a title';
                      }
                      if (length > 200) {
                        return 'Title must be at most 200 characters';
                      }
                      return null;
                    },
                  ),
                  const SizedBox(height: 16),

                  // Email
                  CustomTextField(
                    controller: _emailController,
                    label: 'Email (for response)',
                    prefixIcon: Icons.email,
                    keyboardType: TextInputType.emailAddress,
                    validator: (value) {
                      // Optional.
                      return value == null || value.trim().isEmpty
                          ? null
                          : Validators.validateEmail(value.trim());
                    },
                  ),
                  const SizedBox(height: 16),

                  // Description
                  CustomTextField(
                    controller: _descriptionController,
                    label: widget.isBugReport
                        ? 'Describe the bug (steps to reproduce, expected behavior, etc.)'
                        : 'How can we help you?',
                    prefixIcon: Icons.description,
                    maxLines: 8,
                    validator: (value) {
                      final length = value?.trim().length ?? 0;
                      if (length < 10 || length > 5000) {
                        return 'Use between 10 and 5,000 characters';
                      }
                      return null;
                    },
                  ),
                  const SizedBox(height: 24),

                  // Tips
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: Theme.of(
                        context,
                      ).colorScheme.primaryContainer.withValues(alpha: 0.3),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          widget.isBugReport
                              ? 'Bug Report Tips:'
                              : 'Support Tips:',
                          style: Theme.of(context).textTheme.titleSmall,
                        ),
                        const SizedBox(height: 8),
                        if (widget.isBugReport) ...[
                          const Text('• Include steps to reproduce the bug'),
                          const Text(
                            '• Mention your device type and OS version',
                          ),
                          const Text('• Describe what you expected to happen'),
                          const Text('• Include any error messages you saw'),
                        ] else ...[
                          const Text('• Be specific about your issue'),
                          const Text('• Include relevant details'),
                          const Text('• Check FAQs first for quick answers'),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: 32),

                  // Submit Button
                  CustomButton(
                    text: widget.isBugReport
                        ? 'Submit Bug Report'
                        : 'Submit Request',
                    onPressed: isSubmitting ? null : _submitRequest,
                    isLoading: isSubmitting,
                    icon: Icons.send,
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}
