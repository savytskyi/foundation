import 'package:flutter/material.dart';
import 'package:flutter_app/screens/settings/legal_screen.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:flutter_app/screens/auth/bloc_login_screen.dart'
    show AuthMethod;
import 'package:flutter_app/utils/validators.dart';
import 'package:flutter_app/widgets/auth/intl_phone_input.dart'
    show IntlPhoneInput;
import 'package:flutter_app/widgets/auth/social_login_buttons.dart';
import 'package:flutter_app/widgets/auth/state_widgets/auth_error_widget.dart';
import 'package:flutter_app/widgets/auth/state_widgets/auth_loading_widget.dart';
import 'package:flutter_app/widgets/auth/state_widgets/phone_code_sent_widget.dart';
import 'package:flutter_app/widgets/auth/turnstile_verification_widget.dart';
import 'package:flutter_app/widgets/common/custom_button.dart'
    show CustomButton;
import 'package:flutter_app/widgets/common/custom_textfield.dart'
    show CustomTextField;
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';
import 'package:phone_form_field/phone_form_field.dart';

class SignupScreen extends StatefulWidget {
  const SignupScreen({super.key});

  @override
  State<SignupScreen> createState() => _SignupScreenState();
}

class _SignupScreenState extends State<SignupScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();
  PhoneNumber enteredPhoneNumber = PhoneNumber(isoCode: IsoCode.US, nsn: "");
  bool _agreeToTerms = false;
  String _turnstileToken = '';
  DateTime? _turnstileExpires;

  String get _freshToken =>
      _turnstileExpires?.isAfter(DateTime.now()) == true ? _turnstileToken : '';
  int _turnstileResetSignal = 0;

  // Authentication method selection (email or phone)
  AuthMethod _selectedAuthMethod = AuthMethod.email;

  void _resetTurnstile() {
    setState(() {
      _turnstileToken = '';
      _turnstileResetSignal++;
    });
  }

  @override
  void dispose() {
    _nameController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    _confirmPasswordController.dispose();
    super.dispose();
  }

  Future<void> _signUp() async {
    if (_formKey.currentState!.validate() && _agreeToTerms) {
      FocusScope.of(context).unfocus();

      if (_selectedAuthMethod == AuthMethod.email) {
        context.read<AuthBloc>().add(
          RegisterEvent(
            name: _nameController.text.trim(),
            email: _emailController.text.trim(),
            password: _passwordController.text,
          ),
        );
      } else {
        final phoneNumber = enteredPhoneNumber.international;
        if (phoneNumber.isNotEmpty) {
          final token = _freshToken.isNotEmpty
              ? _freshToken
              : await TurnstileVerificationWidget.requestToken(context);
          if (!mounted || token == null || token.isEmpty) return;

          context.read<AuthBloc>().add(
            RegisterWithPhoneEvent(
              name: _nameController.text.trim(),
              phoneNumber: phoneNumber,
              turnstileToken: token,
            ),
          );
          _resetTurnstile();
          // PhoneFormField validation prevents this fallback in normal submits.
          // coverage:ignore-start
        } else {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Please enter a valid phone number')),
          );
        }
        // coverage:ignore-end
      }
    } else if (!_agreeToTerms) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Please accept the Terms of Service and Privacy Policy',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Sign Up'),
        backgroundColor: Colors.transparent,
        elevation: 0,
      ),
      body: BlocConsumer<AuthBloc, AuthState>(
        // Not while the verification page is on top: it can ask for a new code.
        listenWhen: (_, _) => ModalRoute.of(context)?.isCurrent ?? true,
        listener: (context, state) {
          if (state is AuthPhoneCodeSent) {
            context.push(
              '/auth/verify-phone?phone=${Uri.encodeComponent(state.phoneNumber)}&name=${Uri.encodeComponent(state.name ?? "")}&isRegistration=true',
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
                  ..._buildStateWidgets(state),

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

                  // Name field (always shown)
                  CustomTextField(
                    controller: _nameController,
                    label: 'Full Name',
                    keyboardType: TextInputType.name,
                    validator: (value) {
                      final length = value?.trim().length ?? 0;
                      if (length == 0) {
                        return 'Please enter your full name';
                      }
                      if (length > 150) return 'Use up to 150 characters';
                      return null;
                    },
                  ),

                  const SizedBox(height: 16),

                  if (_selectedAuthMethod == AuthMethod.email) ...[
                    _EmailSignUpForm(
                      emailController: _emailController,
                      passwordController: _passwordController,
                      confirmPasswordController: _confirmPasswordController,
                    ),
                  ] else ...[
                    _PhoneSignUpForm(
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

                  const SizedBox(height: 16),

                  _TermsCheckbox(
                    agreeToTerms: _agreeToTerms,
                    onChanged: (value) {
                      setState(() {
                        _agreeToTerms = value ?? false;
                      });
                    },
                  ),

                  const SizedBox(height: 24),

                  _buildActionWidget(state),

                  const SizedBox(height: 32),

                  const SocialLoginButtons(isSignUp: true),

                  const SizedBox(height: 24),

                  _LoginPrompt(),
                ],
              ),
            ),
          );
        },
      ),
    );
  }

  List<Widget> _buildStateWidgets(AuthState state) {
    return [
      if (state is AuthError) AuthErrorWidget(message: state.message),
      if (state is AuthPhoneCodeSent)
        PhoneCodeSentWidget(
          phoneNumber: state.phoneNumber,
          name: state.name,
          isRegistration: state.isRegistration,
        ),
    ];
  }

  Widget _buildActionWidget(AuthState state) {
    if (state is AuthLoading) {
      return const AuthLoadingWidget();
    } else {
      return _SignUpButton(onPressed: _signUp);
    }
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

class _EmailSignUpForm extends StatelessWidget {
  final TextEditingController emailController;
  final TextEditingController passwordController;
  final TextEditingController confirmPasswordController;

  const _EmailSignUpForm({
    required this.emailController,
    required this.passwordController,
    required this.confirmPasswordController,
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
          validator: Validators.validateNewPassword,
        ),
        const SizedBox(height: 16),
        CustomTextField(
          controller: confirmPasswordController,
          label: 'Confirm Password',
          obscureText: true,
          validator: (value) {
            if (value == null || value.isEmpty) {
              return 'Please confirm your password';
            }
            if (value != passwordController.text) {
              return 'Passwords do not match';
            }
            return null;
          },
        ),
      ],
    );
  }
}

class _PhoneSignUpForm extends StatelessWidget {
  final PhoneNumber phoneNumber;
  final Function(PhoneNumber) onPhoneChanged;

  const _PhoneSignUpForm({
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

class _TermsCheckbox extends StatelessWidget {
  final bool agreeToTerms;
  final Function(bool?) onChanged;

  const _TermsCheckbox({required this.agreeToTerms, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    void open(String title, LegalScreenType type) {
      Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => LegalScreen(title: title, type: type),
        ),
      );
    }

    return Column(
      children: [
        CheckboxListTile(
          value: agreeToTerms,
          onChanged: onChanged,
          title: const Text(
            'I agree to the Terms of Service and Privacy Policy',
          ),
          controlAffinity: ListTileControlAffinity.leading,
        ),
        Wrap(
          children: [
            TextButton(
              onPressed: () => open('Terms of Service', LegalScreenType.terms),
              child: const Text('Terms of Service'),
            ),
            TextButton(
              onPressed: () => open('Privacy Policy', LegalScreenType.privacy),
              child: const Text('Privacy Policy'),
            ),
          ],
        ),
      ],
    );
  }
}

class _SignUpButton extends StatelessWidget {
  final VoidCallback onPressed;

  const _SignUpButton({required this.onPressed});

  @override
  Widget build(BuildContext context) {
    return CustomButton(text: 'Sign Up', onPressed: onPressed);
  }
}

class _LoginPrompt extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return Wrap(
      alignment: WrapAlignment.center,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        const Text('Already have an account? '),
        TextButton(
          onPressed: () {
            context.push('/auth/login');
          },
          child: const Text('Sign In'),
        ),
      ],
    );
  }
}
