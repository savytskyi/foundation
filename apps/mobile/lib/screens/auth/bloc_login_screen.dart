import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:flutter_app/utils/validators.dart';
import 'package:flutter_app/widgets/auth/intl_phone_input.dart';
import 'package:flutter_app/widgets/auth/social_login_buttons.dart';
import 'package:flutter_app/widgets/auth/state_widgets/auth_error_widget.dart';
import 'package:flutter_app/widgets/auth/state_widgets/auth_loading_widget.dart';
import 'package:flutter_app/widgets/auth/state_widgets/password_reset_sent_widget.dart';
import 'package:flutter_app/widgets/auth/state_widgets/phone_code_sent_widget.dart';
import 'package:flutter_app/widgets/auth/turnstile_verification_widget.dart';
import 'package:flutter_app/widgets/common/custom_button.dart';
import 'package:flutter_app/widgets/common/custom_textfield.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import 'package:phone_form_field/phone_form_field.dart';

enum AuthMethod { email, phone }

class BlocLoginScreen extends StatefulWidget {
  const BlocLoginScreen({super.key});

  @override
  State<BlocLoginScreen> createState() => _BlocLoginScreenState();
}

class _BlocLoginScreenState extends State<BlocLoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  PhoneNumber enteredPhoneNumber = PhoneNumber(isoCode: IsoCode.US, nsn: "");
  String _turnstileToken = '';
  DateTime? _turnstileExpires;

  String get _freshToken =>
      _turnstileExpires?.isAfter(DateTime.now()) == true ? _turnstileToken : '';
  int _turnstileResetSignal = 0;

  AuthMethod _selectedAuthMethod = AuthMethod.email;

  void _resetTurnstile() {
    setState(() {
      _turnstileToken = '';
      _turnstileResetSignal++;
    });
  }

  @override
  void dispose() {
    _emailController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _login() async {
    if (_formKey.currentState!.validate()) {
      FocusScope.of(context).unfocus();

      if (_selectedAuthMethod == AuthMethod.email) {
        context.read<AuthBloc>().add(
          LoginEvent(
            email: _emailController.text.trim(),
            password: _passwordController.text,
          ),
        );
      } else {
        final token = _freshToken.isNotEmpty
            ? _freshToken
            : await TurnstileVerificationWidget.requestToken(context);
        if (!mounted || token == null || token.isEmpty) return;

        context.read<AuthBloc>().add(
          RequestPhoneLoginEvent(
            phoneNumber: enteredPhoneNumber.international,
            turnstileToken: token,
          ),
        );
        _resetTurnstile();
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Sign In'),
        backgroundColor: Colors.transparent,
        elevation: 0,
      ),
      body: BlocConsumer<AuthBloc, AuthState>(
        // Not while the verification page is on top: it can ask for a new code.
        listenWhen: (_, _) => ModalRoute.of(context)?.isCurrent ?? true,
        listener: (context, state) {
          if (state is AuthPhoneCodeSent) {
            context.push(
              '/auth/verify-phone?phone=${Uri.encodeComponent(state.phoneNumber)}&isRegistration=false',
            );
          } else if (state is AuthError &&
              _selectedAuthMethod == AuthMethod.phone) {
            _resetTurnstile();
          }
        },
        builder: (context, state) {
          return SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Form(
              key: _formKey,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (state is AuthError)
                    AuthErrorWidget(message: state.message),
                  if (state is AuthPasswordResetSent)
                    PasswordResetSentWidget(email: state.email),
                  if (state is AuthPhoneCodeSent)
                    PhoneCodeSentWidget(
                      phoneNumber: state.phoneNumber,
                      name: state.name,
                      isRegistration: state.isRegistration,
                    ),

                  const SizedBox(height: 32),

                  if (PlatformHelper.canUsePhoneLogin)
                    _AuthMethodSelector(
                      selectedMethod: _selectedAuthMethod,
                      onMethodChanged: (method) {
                        setState(() {
                          _selectedAuthMethod = method;
                          _turnstileToken = '';
                          _turnstileResetSignal++;
                        });
                      },
                    ),

                  const SizedBox(height: 24),

                  if (_selectedAuthMethod == AuthMethod.email) ...[
                    _EmailLoginForm(
                      emailController: _emailController,
                      passwordController: _passwordController,
                    ),
                  ] else ...[
                    _PhoneLoginForm(
                      phoneNumber: enteredPhoneNumber,
                      onPhoneChanged: (phone) {
                        setState(() {
                          if (enteredPhoneNumber != phone &&
                              _turnstileToken.isNotEmpty) {
                            _turnstileToken = '';
                            _turnstileResetSignal++;
                          }
                          enteredPhoneNumber = phone;
                        });
                      },
                    ),
                    const SizedBox(height: 16),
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
                  ],

                  const SizedBox(height: 24),

                  if (state is AuthLoading)
                    const AuthLoadingWidget()
                  else
                    _LoginButton(onPressed: _login),

                  const SizedBox(height: 16),

                  if (_selectedAuthMethod == AuthMethod.email)
                    _ForgotPasswordButton(),

                  const SizedBox(height: 32),

                  const SocialLoginButtons(),

                  const SizedBox(height: 24),

                  _SignUpPrompt(),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

class _AuthMethodSelector extends StatelessWidget {
  final AuthMethod selectedMethod;
  final Function(AuthMethod) onMethodChanged;

  const _AuthMethodSelector({
    required this.selectedMethod,
    required this.onMethodChanged,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        color: Colors.grey.shade100,
        borderRadius: BorderRadius.circular(12),
      ),
      padding: const EdgeInsets.all(4),
      child: Row(
        children: [
          Expanded(
            child: InkWell(
              onTap: () => onMethodChanged(AuthMethod.email),
              child: Container(
                padding: const EdgeInsets.symmetric(vertical: 12),
                decoration: BoxDecoration(
                  color: selectedMethod == AuthMethod.email
                      ? Colors.white
                      : Colors.transparent,
                  borderRadius: BorderRadius.circular(8),
                  boxShadow: selectedMethod == AuthMethod.email
                      ? [
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.1),
                            blurRadius: 4,
                            offset: const Offset(0, 2),
                          ),
                        ]
                      : null,
                ),
                child: const Text(
                  'Email',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontWeight: FontWeight.w500),
                ),
              ),
            ),
          ),
          Expanded(
            child: InkWell(
              onTap: () => onMethodChanged(AuthMethod.phone),
              child: Container(
                padding: const EdgeInsets.symmetric(vertical: 12),
                decoration: BoxDecoration(
                  color: selectedMethod == AuthMethod.phone
                      ? Colors.white
                      : Colors.transparent,
                  borderRadius: BorderRadius.circular(8),
                  boxShadow: selectedMethod == AuthMethod.phone
                      ? [
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.1),
                            blurRadius: 4,
                            offset: const Offset(0, 2),
                          ),
                        ]
                      : null,
                ),
                child: const Text(
                  'Phone',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontWeight: FontWeight.w500),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _EmailLoginForm extends StatelessWidget {
  final TextEditingController emailController;
  final TextEditingController passwordController;

  const _EmailLoginForm({
    required this.emailController,
    required this.passwordController,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        CustomTextField(
          controller: emailController,
          label: 'Email',
          keyboardType: TextInputType.emailAddress,
          validator: Validators.validateEmail,
        ),
        const SizedBox(height: 16),
        CustomTextField(
          controller: passwordController,
          label: 'Password',
          obscureText: true,
          validator: Validators.validatePassword,
        ),
      ],
    );
  }
}

class _PhoneLoginForm extends StatelessWidget {
  final PhoneNumber phoneNumber;
  final Function(PhoneNumber) onPhoneChanged;

  const _PhoneLoginForm({
    required this.phoneNumber,
    required this.onPhoneChanged,
  });

  @override
  Widget build(BuildContext context) {
    return IntlPhoneInput(
      onInputChanged: onPhoneChanged,
      onInputValidated: (isValid) {
        // Handle validation if needed
      },
      initialValue: phoneNumber,
      isRequired: true,
    );
  }
}

class _LoginButton extends StatelessWidget {
  final VoidCallback onPressed;

  const _LoginButton({required this.onPressed});

  @override
  Widget build(BuildContext context) {
    return CustomButton(text: 'Sign In', onPressed: onPressed);
  }
}

class _ForgotPasswordButton extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return TextButton(
      onPressed: () {
        context.push('/auth/forgot-password');
      },
      child: const Text('Forgot Password?'),
    );
  }
}

class _SignUpPrompt extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return Wrap(
      alignment: WrapAlignment.center,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        const Text("Don't have an account? "),
        TextButton(
          onPressed: () {
            context.push('/auth/signup');
          },
          child: const Text('Sign Up'),
        ),
      ],
    );
  }
}
