import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/widgets/auth/state_widgets/auth_error_widget.dart';
import 'package:flutter_app/widgets/auth/state_widgets/auth_loading_widget.dart';
import 'package:flutter_app/widgets/auth/turnstile_verification_widget.dart';
import 'package:flutter_app/widgets/common/custom_button.dart';
import 'package:flutter_app/widgets/common/custom_textfield.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

class PhoneVerificationScreen extends StatefulWidget {
  final String phoneNumber;
  final String? name;
  final bool isRegistration;

  const PhoneVerificationScreen({
    super.key,
    required this.phoneNumber,
    this.name,
    this.isRegistration = false,
  });

  @override
  State<PhoneVerificationScreen> createState() =>
      _PhoneVerificationScreenState();
}

class _PhoneVerificationScreenState extends State<PhoneVerificationScreen> {
  final _formKey = GlobalKey<FormState>();
  final _codeController = TextEditingController();
  Timer? _timer;
  int _resendCountdown = 0;
  String _turnstileToken = '';
  DateTime? _turnstileExpires;

  String get _freshToken =>
      _turnstileExpires?.isAfter(DateTime.now()) == true ? _turnstileToken : '';
  int _turnstileResetSignal = 0;

  @override
  void initState() {
    super.initState();
    _startResendCountdown();
  }

  @override
  void dispose() {
    _codeController.dispose();
    _timer?.cancel();
    super.dispose();
  }

  void _startResendCountdown() {
    _timer?.cancel();
    setState(() {
      _resendCountdown = 60;
    });

    _timer = Timer.periodic(const Duration(seconds: 1), (timer) {
      // dispose cancels the timer before this guard can run in normal lifecycle.
      // coverage:ignore-start
      if (!mounted) {
        timer.cancel();
        return;
      }
      // coverage:ignore-end

      setState(() {
        if (_resendCountdown > 1) {
          _resendCountdown--;
        } else {
          _resendCountdown = 0;
          timer.cancel();
        }
      });
    });
  }

  void _resetTurnstile() {
    setState(() {
      _turnstileToken = '';
      _turnstileResetSignal++;
    });
  }

  Future<void> _verifyCode() async {
    if (_formKey.currentState!.validate()) {
      FocusScope.of(context).unfocus();

      context.read<AuthBloc>().add(
        VerifyPhoneLoginEvent(
          phoneNumber: widget.phoneNumber,
          verificationCode: _codeController.text.trim(),
          name: widget.isRegistration ? widget.name : null,
        ),
      );
    }
  }

  Future<void> _resendCode() async {
    if (_resendCountdown == 0) {
      final token = _freshToken.isNotEmpty
          ? _freshToken
          : await TurnstileVerificationWidget.requestToken(context);
      if (!mounted || token == null || token.isEmpty) return;

      context.read<AuthBloc>().add(
        RequestPhoneLoginEvent(
          phoneNumber: widget.phoneNumber,
          turnstileToken: token,
        ),
      );
      _resetTurnstile();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Verify Phone'),
        backgroundColor: Colors.transparent,
        elevation: 0,
      ),
      body: BlocConsumer<AuthBloc, AuthState>(
        listener: (context, state) {
          if (state is AuthPhoneCodeSent) _startResendCountdown();
        },
        builder: (context, state) {
          return SingleChildScrollView(
            padding: const EdgeInsets.all(24.0),
            child: Form(
              key: _formKey,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (state is AuthError)
                    AuthErrorWidget(message: state.message),

                  const SizedBox(height: 32),

                  _HeaderSection(
                    phoneNumber: widget.phoneNumber,
                    isRegistration: widget.isRegistration,
                  ),

                  const SizedBox(height: 32),

                  _CodeInputField(controller: _codeController),

                  const SizedBox(height: 24),

                  if (state is AuthLoading)
                    const AuthLoadingWidget()
                  else
                    _VerifyButton(onPressed: _verifyCode),

                  const SizedBox(height: 24),

                  TurnstileVerificationWidget(
                    resetSignal: _turnstileResetSignal,
                    onTokenChanged: (token) {
                      setState(() {
                        _turnstileToken = token;
                        _turnstileExpires = DateTime.now().add(
                          const Duration(minutes: 5),
                        );
                      });
                    },
                  ),

                  const SizedBox(height: 12),

                  _ResendCodeButton(
                    countdown: _resendCountdown,
                    onPressed: _resendCode,
                  ),

                  const SizedBox(height: 24),

                  _BackToLoginButton(),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

class _HeaderSection extends StatelessWidget {
  final String phoneNumber;
  final bool isRegistration;

  const _HeaderSection({
    required this.phoneNumber,
    required this.isRegistration,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Column(
      children: [
        Icon(Icons.phone_android, size: 64, color: theme.colorScheme.primary),
        const SizedBox(height: 16),
        Text(
          'Verify Your Phone',
          style: theme.textTheme.headlineMedium?.copyWith(
            fontWeight: FontWeight.bold,
          ),
        ),
        const SizedBox(height: 8),
        Text(
          'We sent a verification code to',
          style: theme.textTheme.bodyLarge?.copyWith(
            color: theme.colorScheme.onSurface.withValues(alpha: 0.7),
          ),
        ),
        const SizedBox(height: 4),
        Text(
          phoneNumber,
          style: theme.textTheme.bodyLarge?.copyWith(
            fontWeight: FontWeight.w600,
          ),
        ),
      ],
    );
  }
}

class _CodeInputField extends StatelessWidget {
  final TextEditingController controller;

  const _CodeInputField({required this.controller});

  @override
  Widget build(BuildContext context) {
    return CustomTextField(
      controller: controller,
      label: 'Verification Code',
      keyboardType: TextInputType.number,
      maxLength: 10,
      validator: (value) {
        if (value == null || value.isEmpty) {
          return 'Please enter the verification code';
        }
        if (!RegExp(r'^\d{4,10}$').hasMatch(value.trim())) {
          return 'Enter 4 to 10 digits';
        }
        return null;
      },
    );
  }
}

class _VerifyButton extends StatelessWidget {
  final VoidCallback onPressed;

  const _VerifyButton({required this.onPressed});

  @override
  Widget build(BuildContext context) {
    return CustomButton(text: 'Verify', onPressed: onPressed);
  }
}

class _ResendCodeButton extends StatelessWidget {
  final int countdown;
  final VoidCallback onPressed;

  const _ResendCodeButton({required this.countdown, required this.onPressed});

  @override
  Widget build(BuildContext context) {
    return TextButton(
      onPressed: countdown == 0 ? onPressed : null,
      child: Text(
        countdown > 0
            ? 'Resend code in ${countdown}s'
            : 'Resend verification code',
      ),
    );
  }
}

class _BackToLoginButton extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return OutlinedButton(
      onPressed: () => context.go('/auth/login'),
      child: const Text('Back to Login'),
    );
  }
}
