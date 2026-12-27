import 'package:flutter/material.dart';
import 'package:flutter_app/config/app_constants.dart';
import 'package:flutter_app/services/consent_service.dart';
import 'package:go_router/go_router.dart';
import 'package:flutter_app/widgets/auth/social_login_buttons.dart';

class LoginHomeScreen extends StatelessWidget {
  const LoginHomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Scaffold(
      body: SafeArea(
        // Scrolls only when the content does not fit.
        child: CustomScrollView(
          slivers: [
            SliverFillRemaining(
              hasScrollBody: false,
              child: Padding(
                padding: const EdgeInsets.all(24.0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Spacer(flex: 1),

                    // App logo or icon
                    Center(
                      child: Container(
                        width: 100,
                        height: 100,
                        decoration: BoxDecoration(
                          color: theme.colorScheme.primary.withValues(
                            alpha: 0.1,
                          ),
                          shape: BoxShape.circle,
                        ),
                        child: Icon(
                          Icons.flutter_dash,
                          size: 60,
                          color: theme.colorScheme.primary,
                        ),
                      ),
                    ),

                    const SizedBox(height: 24),

                    // App name
                    Center(
                      child: Text(
                        AppConstants.appName,
                        style: theme.textTheme.headlineMedium?.copyWith(
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                    ),

                    const SizedBox(height: 8),

                    // Tagline
                    Center(
                      child: Text(
                        'Your Complete App Template',
                        textAlign: TextAlign.center,
                        style: theme.textTheme.bodyLarge?.copyWith(
                          color: theme.colorScheme.onSurface.withValues(
                            alpha: 0.7,
                          ),
                        ),
                      ),
                    ),

                    const Spacer(flex: 2),

                    // Social login buttons with enhanced layout for home screen
                    const SocialLoginButtons(isSignUp: false),

                    const SizedBox(height: 24),

                    // Email login button
                    OutlinedButton.icon(
                      onPressed: () => context.go('/auth/login'),
                      icon: const Icon(Icons.email),
                      label: const Text('Login with Email or Phone Number'),
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: 16),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(8),
                        ),
                      ),
                    ),

                    const SizedBox(height: 24),

                    // Sign up option
                    Wrap(
                      alignment: WrapAlignment.center,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        const Text("Don't have an account?"),
                        TextButton(
                          onPressed: () => context.go('/auth/signup'),
                          child: const Text('Sign up'),
                        ),
                      ],
                    ),

                    if (ConsentService().isAvailable)
                      TextButton(
                        onPressed: () => context.push('/auth/privacy-choices'),
                        child: const Text('Privacy choices'),
                      ),

                    const Spacer(flex: 1),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
