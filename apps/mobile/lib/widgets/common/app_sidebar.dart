import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/config/app_config.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/widgets/common/user_avatar.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

class AppSidebar extends StatelessWidget {
  final bool isCollapsed;
  final VoidCallback? onToggle;
  final bool isLargeScreen;

  const AppSidebar({
    super.key,
    this.isCollapsed = false,
    this.onToggle,
    this.isLargeScreen = false,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return BlocBuilder<AuthBloc, AuthState>(
      builder: (context, state) {
        final user = state is AuthAuthenticated ? state.user : null;

        return Container(
          width: isCollapsed ? 70 : 200,
          decoration: BoxDecoration(
            color: Colors.transparent, // theme.colorScheme.surface,
          ),
          child: Column(
            children: [
              // User header
              _buildUserHeader(context, user, theme),

              // Navigation items
              Expanded(
                child: ListView(
                  padding: EdgeInsets.zero,
                  children: [
                    _buildNavTile(context, Icons.home, 'Home', '/home'),
                    if (AppConfig.sampleActionsEnabled)
                      _buildNavTile(context, Icons.bolt, 'Actions', '/actions'),
                    if (!isLargeScreen) const Divider(),
                    if (AppConfig.chatEnabled)
                      _buildNavTile(
                        context,
                        Icons.chat_bubble_outline,
                        'Chat',
                        '/home/chat',
                      ),
                    if (AppConfig.billingEnabled) ...[
                      _buildNavTile(
                        context,
                        Icons.card_membership,
                        'Subscriptions',
                        '/home/subscriptions',
                      ),
                      _buildNavTile(
                        context,
                        Icons.shopping_cart,
                        'Store',
                        '/home/store',
                      ),
                    ],
                    _buildNavTile(
                      context,
                      Icons.settings,
                      'Settings',
                      '/settings',
                    ),
                  ],
                ),
              ),

              // Bottom section
              if (!isLargeScreen) const Divider(),
              if (onToggle != null) _buildToggleButton(context, theme),
              _buildLogoutTile(context, theme),
              const SizedBox(height: 16),
            ],
          ),
        );
      },
    );
  }

  Widget _buildUserHeader(BuildContext context, User? user, ThemeData theme) {
    if (isCollapsed) {
      return Container(
        height: 80,
        margin: const EdgeInsets.only(top: 30),
        padding: const EdgeInsets.all(16),
        child: UserAvatar(
          name: user?.name,
          photoUrl: user?.profilePhotoUrl,
          textStyle: const TextStyle(fontSize: 16),
        ),
      );
    }

    // Custom centered header instead of UserAccountsDrawerHeader
    return Container(
      height: 184,
      // Adjust height as needed
      margin: isLargeScreen ? const EdgeInsets.only(top: 30) : EdgeInsets.zero,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.transparent,
        // Optional: Add gradient or other decoration
        // gradient: LinearGradient(
        //   colors: [theme.colorScheme.primaryContainer, theme.colorScheme.surface],
        //   begin: Alignment.topCenter,
        //   end: Alignment.bottomCenter,
        // ),
      ),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          UserAvatar(
            name: user?.name,
            photoUrl: user?.profilePhotoUrl,
            radius: 32,
            textStyle: const TextStyle(fontSize: 24),
          ),
          const SizedBox(height: 12),
          Text(
            user?.name ?? 'User',
            style: theme.textTheme.titleMedium?.copyWith(
              fontWeight: FontWeight.bold,
            ),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 4),
          Text(
            user?.email ?? user?.phoneNumber ?? '',
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurface.withValues(alpha: 0.7),
            ),
            textAlign: TextAlign.center,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
        ],
      ),
    );
  }

  Widget _buildNavTile(
    BuildContext context,
    IconData icon,
    String title,
    String route,
  ) {
    final currentRoute = GoRouterState.of(context).uri.toString();
    final isSelected = route == '/home'
        ? (currentRoute == '/home' || currentRoute == '/')
        : currentRoute.startsWith(route);

    if (isCollapsed) {
      return Tooltip(
        message: title,
        child: Container(
          margin: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
          child: InkWell(
            onTap: () => context.go(route),
            borderRadius: BorderRadius.circular(8),
            child: Container(
              height: 56,
              decoration: BoxDecoration(
                color: isSelected
                    ? Theme.of(context).colorScheme.primaryContainer
                    : null,
                borderRadius: BorderRadius.circular(8),
              ),
              child: Icon(
                icon,
                color: isSelected
                    ? Theme.of(context).colorScheme.onSurface
                    : Theme.of(context).colorScheme.onSurface.withAlpha(100),
                weight: 100,
                size: 20,
              ),
            ),
          ),
        ),
      );
    }

    TextStyle? textStyle = Theme.of(context).textTheme.labelSmall;
    if (isSelected) {
      textStyle = textStyle?.copyWith(fontWeight: FontWeight.w600);
    }

    return ListTile(
      leading: Icon(icon, weight: 100, size: 20),
      title: Text(title, style: textStyle),
      selected: isSelected,
      onTap: () => context.go(route),
    );
  }

  Widget _buildToggleButton(BuildContext context, ThemeData theme) {
    if (isCollapsed) {
      return Tooltip(
        message: 'Expand sidebar',
        child: Container(
          margin: const EdgeInsets.all(8),
          child: InkWell(
            onTap: onToggle,
            borderRadius: BorderRadius.circular(8),
            child: Container(
              height: 56,
              decoration: BoxDecoration(borderRadius: BorderRadius.circular(8)),
              child: Icon(
                Icons.menu,
                color: theme.colorScheme.onSurface.withAlpha(100),
                weight: 100,
                size: 20,
              ),
            ),
          ),
        ),
      );
    }

    return ListTile(
      leading: const Icon(Icons.menu_open, weight: 100, size: 20),
      title: Text('Collapse', style: Theme.of(context).textTheme.labelSmall),
      onTap: onToggle,
    );
  }

  Widget _buildLogoutTile(BuildContext context, ThemeData theme) {
    if (isCollapsed) {
      return Tooltip(
        message: 'Logout',
        child: Container(
          margin: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
          child: InkWell(
            onTap: () => _showLogoutDialog(context),
            borderRadius: BorderRadius.circular(8),
            child: Container(
              height: 56,
              decoration: BoxDecoration(borderRadius: BorderRadius.circular(8)),
              child: Icon(
                Icons.logout,
                color: theme.colorScheme.onSurface.withAlpha(100),
                weight: 100,
                size: 20,
              ),
            ),
          ),
        ),
      );
    }

    return ListTile(
      leading: const Icon(Icons.logout, weight: 100, size: 20),
      title: Text('Logout', style: Theme.of(context).textTheme.labelSmall),
      onTap: () => _showLogoutDialog(context),
    );
  }

  void _showLogoutDialog(BuildContext context) {
    showDialog(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Logout'),
        content: const Text('Are you sure you want to logout?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            onPressed: () async {
              Navigator.pop(context);
              context.read<AuthBloc>().add(const LogoutEvent());
              if (context.mounted) {
                context.go('/auth');
              }
            },
            style: ElevatedButton.styleFrom(
              backgroundColor: Theme.of(context).colorScheme.error,
            ),
            child: const Text('Logout'),
          ),
        ],
      ),
    );
  }
}
