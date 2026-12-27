import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

class EmailVerificationBanner extends StatefulWidget {
  const EmailVerificationBanner({super.key});

  @override
  State<EmailVerificationBanner> createState() =>
      _EmailVerificationBannerState();
}

class _EmailVerificationBannerState extends State<EmailVerificationBanner> {
  bool _isSending = false;

  Future<void> _resendVerificationEmail() async {
    if (_isSending) {
      return;
    }

    setState(() {
      _isSending = true;
    });

    try {
      await context.read<AuthRepository>().resendVerificationEmail();

      if (!mounted) {
        return;
      }

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Verification email sent. Please check your inbox.'),
        ),
      );
    } catch (e) {
      AppLogger.logError('EmailVerificationBanner._resendVerificationEmail', e);

      if (!mounted) {
        return;
      }

      final message = describeError(e);
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(message)));
    } finally {
      if (mounted) {
        setState(() {
          _isSending = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<AuthBloc, AuthState>(
      builder: (context, state) {
        final user = state is AuthAuthenticated ? state.user : null;

        if (user == null || user.email == null || user.emailVerified) {
          return const SizedBox.shrink();
        }

        final theme = Theme.of(context);
        final isCompact = MediaQuery.of(context).size.width < 720;
        final title = Text(
          'Email not verified',
          style: theme.textTheme.titleSmall?.copyWith(
            color: theme.colorScheme.onErrorContainer,
            fontWeight: FontWeight.w700,
          ),
        );
        final action = FilledButton.tonal(
          onPressed: _isSending ? null : _resendVerificationEmail,
          child: Text(_isSending ? 'Sending...' : 'Send verification email'),
        );

        return Material(
          color: theme.colorScheme.errorContainer,
          child: SafeArea(
            bottom: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
              child: isCompact
                  ? Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Icon(
                              Icons.warning_amber_rounded,
                              color: theme.colorScheme.onErrorContainer,
                            ),
                            const SizedBox(width: 10),
                            Expanded(child: title),
                          ],
                        ),
                        const SizedBox(height: 12),
                        SizedBox(width: double.infinity, child: action),
                      ],
                    )
                  : Row(
                      children: [
                        Icon(
                          Icons.warning_amber_rounded,
                          color: theme.colorScheme.onErrorContainer,
                        ),
                        const SizedBox(width: 10),
                        Expanded(child: title),
                        action,
                      ],
                    ),
            ),
          ),
        );
      },
    );
  }
}
