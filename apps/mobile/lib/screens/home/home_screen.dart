import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/config/app_config.dart';
import 'package:flutter_app/config/theme.dart';
import 'package:flutter_app/screens/main/main_layout.dart';
import 'package:flutter_app/widgets/common/foundation_panel.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isMobile = MediaQuery.sizeOf(context).width < 768;

    return BlocBuilder<AuthBloc, AuthState>(
      builder: (context, state) {
        final user = state is AuthAuthenticated ? state.user : null;

        return Scaffold(
          backgroundColor: Colors.transparent,
          appBar: AppBar(
            title: const Text('Home'),
            leading: isMobile
                ? IconButton(
                    icon: const Icon(Icons.menu),
                    tooltip: 'Open menu',
                    onPressed: () => MainLayout.openDrawer(context),
                  )
                : null,
            automaticallyImplyLeading: false,
          ),
          body: SafeArea(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(20),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 760),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      FoundationPanel(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const FoundationMark(),
                            const SizedBox(height: 17),
                            Text(
                              'Welcome, ${user?.name ?? 'User'}!',
                              style: theme.textTheme.headlineLarge?.copyWith(
                                color: AppTheme.onFeatureColor,
                              ),
                            ),
                            const SizedBox(height: 6),
                            Text(
                              'What would you like to do today?',
                              style: theme.textTheme.bodyMedium?.copyWith(
                                color: AppTheme.featureMutedColor,
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (AppConfig.chatEnabled) ...[
                        const SizedBox(height: 14),
                        _HomeTile(
                          title: 'Chat',
                          description: 'Send and receive messages in real-time',
                          icon: Icons.chat_bubble_outline,
                          onTap: () => context.push('/home/chat'),
                        ),
                      ],
                      if (AppConfig.billingEnabled) ...[
                        const SizedBox(height: 14),
                        LayoutBuilder(
                          builder: (context, constraints) {
                            final tiles = [
                              _HomeTile(
                                title: 'Subscriptions',
                                description: 'Manage your subscription plans',
                                icon: Icons.layers_outlined,
                                onTap: () =>
                                    context.push('/home/subscriptions'),
                              ),
                              _HomeTile(
                                title: 'Store',
                                description: 'Buy credits!',
                                icon: Icons.shopping_bag_outlined,
                                warm: true,
                                onTap: () => context.push('/home/store'),
                              ),
                            ];
                            final scale = MediaQuery.textScalerOf(context);
                            if (constraints.maxWidth >= 350 &&
                                scale.scale(16) <= 20) {
                              return IntrinsicHeight(
                                child: Row(
                                  crossAxisAlignment:
                                      CrossAxisAlignment.stretch,
                                  children: [
                                    Expanded(child: tiles.first),
                                    const SizedBox(width: 12),
                                    Expanded(child: tiles.last),
                                  ],
                                ),
                              );
                            }
                            return Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                tiles.first,
                                const SizedBox(height: 12),
                                tiles.last,
                              ],
                            );
                          },
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}

class _HomeTile extends StatelessWidget {
  final String title;
  final String description;
  final IconData icon;
  final VoidCallback onTap;
  final bool warm;

  const _HomeTile({
    required this.title,
    required this.description,
    required this.icon,
    required this.onTap,
    this.warm = false,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final color = theme.colorScheme;
    const radius = BorderRadius.all(Radius.circular(24));
    return Card(
      margin: EdgeInsets.zero,
      color: warm ? color.tertiaryContainer : color.surface,
      shape: RoundedRectangleBorder(
        borderRadius: radius,
        side: BorderSide(color: color.outlineVariant),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: radius,
        child: Padding(
          padding: const EdgeInsets.all(15),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Container(
                    width: 40,
                    height: 40,
                    decoration: BoxDecoration(
                      color: warm ? color.surface : color.primaryContainer,
                      borderRadius: BorderRadius.circular(13),
                    ),
                    child: Icon(icon, size: 22, color: color.primary),
                  ),
                  Icon(Icons.arrow_forward, color: color.onSurfaceVariant),
                ],
              ),
              const SizedBox(height: 10),
              Text(title, style: theme.textTheme.titleLarge),
              const SizedBox(height: 3),
              Text(
                description,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: color.onSurfaceVariant,
                  height: 1.4,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
