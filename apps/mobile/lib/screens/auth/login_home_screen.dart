import 'package:flutter/material.dart';
import 'package:flutter_app/config/app_constants.dart';
import 'package:flutter_app/config/theme.dart';
import 'package:flutter_app/services/consent_service.dart';
import 'package:flutter_app/widgets/auth/social_login_buttons.dart';
import 'package:flutter_app/widgets/common/foundation_panel.dart';
import 'package:go_router/go_router.dart';

class LoginHomeScreen extends StatelessWidget {
  const LoginHomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final showPrivacy = ConsentService().isAvailable;

    return Scaffold(
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) {
            final panelHeight =
                (constraints.maxHeight - (showPrivacy ? 280 : 230))
                    .clamp(0.0, 620.0)
                    .toDouble();
            return SingleChildScrollView(
              padding: const EdgeInsets.all(20),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 520),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      FoundationPanel(
                        padding: const EdgeInsets.all(24),
                        child: ConstrainedBox(
                          constraints: BoxConstraints(minHeight: panelHeight),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisSize: MainAxisSize.min,
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              const FoundationMark(),
                              const SizedBox(height: 12),
                              if (constraints.maxHeight >= 520)
                                const Center(child: FoundationArtwork()),
                              const SizedBox(height: 12),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    AppConstants.appName,
                                    style: theme.textTheme.displayMedium
                                        ?.copyWith(
                                          color: AppTheme.onFeatureColor,
                                        ),
                                  ),
                                  const SizedBox(height: 8),
                                  Text(
                                    'Sign in to your account or create one to get started.',
                                    style: theme.textTheme.bodyLarge?.copyWith(
                                      color: AppTheme.featureMutedColor,
                                    ),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 16),
                      const SocialLoginButtons(isSignUp: false),
                      FilledButton.icon(
                        onPressed: () => context.go('/auth/login'),
                        icon: const Icon(Icons.mail_outline),
                        label: const Text('Login with Email or Phone Number'),
                      ),
                      const SizedBox(height: 4),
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
                      if (showPrivacy)
                        TextButton(
                          onPressed: () =>
                              context.push('/auth/privacy-choices'),
                          child: const Text('Privacy choices'),
                        ),
                    ],
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}
