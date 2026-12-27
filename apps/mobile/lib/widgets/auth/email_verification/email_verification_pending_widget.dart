import 'package:flutter/material.dart';
import 'package:flutter_app/models/user_model.dart';

class EmailVerificationPendingWidget extends StatelessWidget {
  final User? user;
  final VoidCallback? onResendEmail;
  final VoidCallback? onRefresh;

  const EmailVerificationPendingWidget({
    super.key,
    this.user,
    this.onResendEmail,
    this.onRefresh,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Email Verification'),
        centerTitle: true,
      ),
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(32),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                Icons.email_outlined,
                size: 80,
                color: theme.colorScheme.primary,
              ),
              const SizedBox(height: 24),
              Text(
                'Verify Your Email',
                style: theme.textTheme.headlineSmall,
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 16),
              if (user?.email != null) ...[
                Text(
                  'We\'ve sent a verification email to:',
                  style: theme.textTheme.bodyLarge,
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 8),
                Text(
                  user!.email!,
                  style: theme.textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.bold,
                  ),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 24),
                Text(
                  'Please check your email and click the verification link to continue.',
                  style: theme.textTheme.bodyMedium,
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 32),
                if (onResendEmail != null)
                  OutlinedButton(
                    onPressed: onResendEmail,
                    child: const Text('Resend Verification Email'),
                  ),
                const SizedBox(height: 16),
                if (onRefresh != null)
                  ElevatedButton(
                    onPressed: onRefresh,
                    child: const Text('I\'ve Verified - Refresh'),
                  ),
              ] else ...[
                Text(
                  'Please check your email for the verification link.',
                  style: theme.textTheme.bodyLarge,
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 32),
                if (onRefresh != null)
                  ElevatedButton(
                    onPressed: onRefresh,
                    child: const Text('Refresh'),
                  ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
