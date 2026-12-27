import 'package:flutter/material.dart';
import 'package:flutter_app/utils/navigation.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/profile/profile_bloc.dart';
import 'package:flutter_app/blocs/profile/profile_event.dart';
import 'package:flutter_app/blocs/profile/profile_state.dart';
import 'package:flutter_app/widgets/common/custom_app_bar.dart'
    show CustomAppBar;
import 'package:flutter_app/widgets/common/custom_button.dart';
import 'package:flutter_app/widgets/common/custom_textfield.dart'
    show CustomTextField;
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

class DeleteAccountScreen extends StatefulWidget {
  const DeleteAccountScreen({super.key});

  @override
  State<DeleteAccountScreen> createState() => _DeleteAccountScreenState();
}

class _DeleteAccountScreenState extends State<DeleteAccountScreen> {
  final _confirmationController = TextEditingController();
  final _passwordController = TextEditingController();
  bool _confirmed = false;

  @override
  void dispose() {
    _confirmationController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _deleteAccount() async {
    // The button is disabled until this checkbox is selected.
    // coverage:ignore-start
    if (!_confirmed) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please confirm that you understand the consequences'),
        ),
      );
      return;
    }
    // coverage:ignore-end

    // Check if user typed "DELETE" correctly
    // The button is disabled until the confirmation text is exact.
    // coverage:ignore-start
    if (_confirmationController.text.trim() != 'DELETE') {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Please type DELETE exactly as shown to continue'),
        ),
      );
      return;
    }
    // coverage:ignore-end

    // Show final confirmation dialog
    final confirmed = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (context) => AlertDialog(
        title: const Text('Final Confirmation'),
        content: const Text(
          'This action cannot be undone. Your account and all associated data will be permanently deleted.\n\nAre you absolutely sure?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.pop(context, true),
            style: ElevatedButton.styleFrom(
              backgroundColor: Theme.of(context).colorScheme.error,
            ),
            child: const Text('Delete My Account'),
          ),
        ],
      ),
    );

    if (confirmed == true && mounted) {
      final authState = context.read<AuthBloc>().state;
      if (authState is AuthAuthenticated) {
        final password = _passwordController.text;
        context.read<ProfileBloc>().add(
          DeleteAccountEvent(
            userId: authState.user.id,
            password: password.isEmpty ? null : password,
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return BlocConsumer<ProfileBloc, ProfileState>(
      listener: (context, state) {
        if (state is ProfileDeleted) {
          // The session ended with the account; there is nothing to log out.
          context.read<AuthBloc>().add(const SessionEndedEvent());
          final stores = [
            if (state.activeStoreSubscriptions.contains('APPLE'))
              'the App Store',
            if (state.activeStoreSubscriptions.contains('GOOGLE'))
              'Google Play',
          ].join(' and ');
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              duration: Duration(seconds: stores.isEmpty ? 4 : 15),
              content: Text(
                stores.isEmpty
                    ? 'Account deleted successfully'
                    : 'Account deleted. $stores will keep charging you until '
                          'you cancel your subscription there.',
              ),
            ),
          );
          context.go('/auth');
        } else if (state is ProfileError) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text('Failed to delete account: ${state.message}'),
              backgroundColor: Theme.of(context).colorScheme.error,
            ),
          );
        }
      },
      builder: (context, state) {
        final theme = Theme.of(context);
        final isDeleting = state is ProfileDeleting;
        final auth = context.watch<AuthBloc>().state;
        final hasPassword = auth is AuthAuthenticated
            ? auth.user.hasPassword
            : null;

        return PopScope(
          canPop: !isDeleting,
          child: Scaffold(
            appBar: CustomAppBar(
              title: 'Delete Account',
              onBackPressed: isDeleting ? () {} : null,
            ),
            body: SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // Warning Icon
                  Icon(
                    Icons.warning_amber_rounded,
                    size: 80,
                    color: theme.colorScheme.error,
                  ),
                  const SizedBox(height: 24),

                  // Title
                  Text(
                    'Delete Your Account',
                    style: theme.textTheme.headlineSmall?.copyWith(
                      color: theme.colorScheme.error,
                      fontWeight: FontWeight.bold,
                    ),
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 16),

                  // Warning Message
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: theme.colorScheme.errorContainer.withValues(
                        alpha: 0.3,
                      ),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: theme.colorScheme.error.withValues(alpha: 0.5),
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'This action is permanent and cannot be undone!',
                          style: theme.textTheme.titleMedium?.copyWith(
                            color: theme.colorScheme.error,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        const SizedBox(height: 12),
                        const Text('Deleting your account will:'),
                        const SizedBox(height: 8),
                        _buildConsequenceItem(
                          '• Remove all your personal information',
                        ),
                        _buildConsequenceItem(
                          '• Cancel subscriptions you pay for by card',
                        ),
                        _buildConsequenceItem(
                          '• Not cancel App Store or Google Play '
                          'subscriptions. Cancel those in the store first',
                        ),
                        _buildConsequenceItem(
                          '• Delete all your data permanently',
                        ),
                        _buildConsequenceItem(
                          '• Remove access to all services',
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 24),

                  // Password verification for password-based accounts
                  Text(
                    'Confirm your password',
                    style: theme.textTheme.bodyLarge?.copyWith(
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                  const SizedBox(height: 12),
                  CustomTextField(
                    controller: _passwordController,
                    label: 'Password',
                    prefixIcon: Icons.lock_outline,
                    obscureText: true,
                    showTogglePasswordVisibility: true,
                  ),
                  const SizedBox(height: 8),
                  Text(
                    switch (hasPassword) {
                      true =>
                        'Enter your current password to delete this account.',
                      false =>
                        'You can leave this blank because your account has no password.',
                      null =>
                        'Enter your password if you have one. Accounts using only phone or social sign-in can leave this blank.',
                    },
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                      fontStyle: FontStyle.italic,
                    ),
                  ),
                  const SizedBox(height: 24),

                  // Confirmation text field
                  Text(
                    'To confirm deletion, type DELETE in the field below:',
                    style: theme.textTheme.bodyLarge?.copyWith(
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                  const SizedBox(height: 12),
                  CustomTextField(
                    controller: _confirmationController,
                    label: 'Type DELETE to confirm',
                    prefixIcon: Icons.text_fields,
                    onChanged: (value) {
                      // Trigger rebuild to update button state
                      setState(() {});
                    },
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'Please type exactly: DELETE',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.error,
                      fontStyle: FontStyle.italic,
                    ),
                  ),
                  const SizedBox(height: 24),

                  // Confirmation checkbox
                  CheckboxListTile(
                    value: _confirmed,
                    onChanged: (value) {
                      setState(() {
                        _confirmed = value ?? false;
                      });
                    },
                    title: const Text(
                      'I understand that this action is permanent and all my data will be deleted',
                      style: TextStyle(fontSize: 14),
                    ),
                    controlAffinity: ListTileControlAffinity.leading,
                    contentPadding: EdgeInsets.zero,
                  ),
                  const SizedBox(height: 32),

                  // Delete button
                  CustomButton(
                    text: 'Delete My Account',
                    onPressed:
                        (_confirmed &&
                            _confirmationController.text.trim() == 'DELETE')
                        ? _deleteAccount
                        : null,
                    isLoading: isDeleting,
                    backgroundColor: theme.colorScheme.error,
                  ),
                  const SizedBox(height: 16),

                  // Cancel button
                  OutlinedButton(
                    onPressed: isDeleting ? null : () => goBack(context),
                    child: const Text('Cancel'),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _buildConsequenceItem(String text) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Text(
        text,
        style: TextStyle(color: Theme.of(context).colorScheme.error),
      ),
    );
  }
}
