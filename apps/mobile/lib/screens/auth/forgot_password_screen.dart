import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/utils/validators.dart';
import 'package:flutter_app/widgets/auth/state_widgets/auth_error_widget.dart';
import 'package:flutter_app/widgets/auth/state_widgets/auth_loading_widget.dart';
import 'package:flutter_app/widgets/auth/state_widgets/password_reset_sent_widget.dart';
import 'package:flutter_app/widgets/common/custom_button.dart';
import 'package:flutter_app/widgets/common/custom_textfield.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailController = TextEditingController();

  @override
  void dispose() {
    _emailController.dispose();
    super.dispose();
  }

  Future<void> _sendResetLink() async {
    if (_formKey.currentState!.validate()) {
      FocusScope.of(context).unfocus();

      context.read<AuthBloc>().add(
        ForgotPasswordEvent(email: _emailController.text.trim()),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Reset Password'),
        backgroundColor: Colors.transparent,
        elevation: 0,
      ),
      body: BlocBuilder<AuthBloc, AuthState>(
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
                  if (state is AuthPasswordResetSent)
                    PasswordResetSentWidget(email: state.email),

                  const SizedBox(height: 32),

                  Text(
                    'Forgot Password?',
                    style: theme.textTheme.headlineMedium?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
                  ),

                  const SizedBox(height: 8),

                  Text(
                    'Enter your email address and we\'ll send you a link to reset your password.',
                    style: theme.textTheme.bodyLarge?.copyWith(
                      color: theme.colorScheme.onSurface.withValues(alpha: 0.7),
                    ),
                  ),

                  const SizedBox(height: 32),

                  _EmailField(controller: _emailController),

                  const SizedBox(height: 24),

                  if (state is AuthLoading)
                    const AuthLoadingWidget()
                  else if (state is AuthPasswordResetSent)
                    _BackToLoginButton()
                  else
                    _SendResetLinkButton(onPressed: _sendResetLink),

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

class _EmailField extends StatelessWidget {
  final TextEditingController controller;

  const _EmailField({required this.controller});

  @override
  Widget build(BuildContext context) {
    return CustomTextField(
      controller: controller,
      label: 'Email',
      keyboardType: TextInputType.emailAddress,
      validator: Validators.validateEmail,
      prefixIcon: Icons.email,
    );
  }
}

class _SendResetLinkButton extends StatelessWidget {
  final VoidCallback onPressed;

  const _SendResetLinkButton({required this.onPressed});

  @override
  Widget build(BuildContext context) {
    return CustomButton(text: 'Send Reset Link', onPressed: onPressed);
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
