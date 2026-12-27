// lib/screens/auth/email_verification_screen.dart
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/utils/app_logger.dart' show AppLogger;
import 'package:flutter_app/widgets/auth/email_verification/email_already_verified_widget.dart';
import 'package:flutter_app/widgets/auth/email_verification/email_verifying_widget.dart';
import 'package:flutter_app/widgets/auth/email_verification/email_verification_success_widget.dart';
import 'package:flutter_app/widgets/auth/email_verification/email_verification_pending_widget.dart';
import 'package:flutter_app/widgets/auth/email_verification/email_verification_error_widget.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

class EmailVerificationScreen extends StatefulWidget {
  final String? token;

  const EmailVerificationScreen({super.key, this.token});

  @override
  State<EmailVerificationScreen> createState() =>
      _EmailVerificationScreenState();
}

class _EmailVerificationScreenState extends State<EmailVerificationScreen> {
  bool _isVerifying = false;
  bool _isVerified = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    if (widget.token != null) {
      _verifyEmail(widget.token!);
    }
  }

  Future<void> _verifyEmail(String token) async {
    setState(() {
      _isVerifying = true;
      _error = null;
    });

    try {
      final authRepository = context.read<AuthRepository>();
      final result = await authRepository.verifyEmailFromToken(token);

      if (!mounted) {
        return;
      }

      if (!result) {
        setState(() {
          _isVerifying = false;
          _error = 'Email verification failed. Please try again.';
        });
        return;
      }

      setState(() {
        _isVerified = true;
        _isVerifying = false;
      });

      // Refresh user data
      context.read<AuthBloc>().add(const RefreshCurrentUserEvent());

      // Show success and navigate after delay
      await Future.delayed(const Duration(seconds: 2));
      if (mounted) {
        context.go('/home');
      }
    } catch (e) {
      AppLogger.logError('EmailVerificationScreen._verifyEmail', e);
      if (mounted) {
        setState(() {
          _error = describeError(e);
          _isVerifying = false;
        });
      }
    }
  }

  Future<void> _resendVerificationEmail() async {
    setState(() {
      _error = null;
    });

    try {
      final authRepository = context.read<AuthRepository>();
      await authRepository.resendVerificationEmail();

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Verification email sent! Please check your inbox.'),
            duration: Duration(seconds: 5),
          ),
        );
      }
    } catch (e) {
      AppLogger.logError('EmailVerificationScreen._resendVerificationEmail', e);
      if (mounted) {
        setState(() {
          _error = describeError(e);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<AuthBloc, AuthState>(
      builder: (context, state) {
        return _buildStateWidget(state);
      },
    );
  }

  Widget _buildStateWidget(AuthState state) {
    final user = state is AuthAuthenticated ? state.user : null;

    // If user is already verified, show success
    if (user?.emailVerified == true && widget.token == null) {
      return const EmailAlreadyVerifiedWidget();
    }

    // Verifying state
    if (_isVerifying) {
      return const EmailVerifyingWidget();
    }

    // Verified state
    if (_isVerified) {
      return const EmailVerificationSuccessWidget();
    }

    // Error state
    if (_error != null) {
      return EmailVerificationErrorWidget(
        message: _error!,
        onRetry: () {
          setState(() {
            _error = null;
          });
          if (widget.token != null) {
            _verifyEmail(widget.token!);
          }
        },
      );
    }

    // Default state - waiting for verification
    return EmailVerificationPendingWidget(
      user: user,
      onResendEmail: () => _resendVerificationEmail(),
      onRefresh: () {
        context.read<AuthBloc>().add(const RefreshCurrentUserEvent());
      },
    );
  }
}
