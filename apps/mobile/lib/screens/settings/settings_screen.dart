import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/services/consent_service.dart';
import 'package:flutter_app/widgets/common/user_avatar.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isMobile = MediaQuery.of(context).size.width < 768;

    return BlocBuilder<AuthBloc, AuthState>(
      builder: (context, state) {
        final user = state is AuthAuthenticated ? state.user : null;

        return Scaffold(
          backgroundColor: Colors.transparent,
          appBar: AppBar(
            title: const Text('Settings'),
            automaticallyImplyLeading: isMobile,
          ),
          body: ListView(
            children: [
              // User Profile Section
              if (user != null) ...[
                _buildProfileHeader(context, user),
                const SizedBox(height: 16),
              ],

              // Account Settings
              _buildSectionHeader(context, 'Account'),
              _buildSettingsTile(
                context,
                icon: Icons.person,
                title: 'Profile',
                subtitle: 'View and edit your profile',
                onTap: () => context.push('/home/profile'),
              ),
              _buildSettingsTile(
                context,
                icon: Icons.security,
                title: 'Privacy & Security',
                subtitle: 'Manage your account security',
                onTap: () => context.push('/home/settings/legal-pp'),
              ),
              if (ConsentService().isAvailable)
                _buildSettingsTile(
                  context,
                  icon: Icons.tune,
                  title: 'Privacy choices',
                  subtitle: 'Turn analytics and marketing on or off',
                  onTap: () => context.push('/home/settings/privacy-choices'),
                ),

              const SizedBox(height: 16),

              // Support Section
              _buildSectionHeader(context, 'Support'),
              _buildSettingsTile(
                context,
                icon: Icons.help_outline,
                title: 'FAQs',
                subtitle: 'Frequently asked questions',
                onTap: () => context.push('/home/settings/faq'),
              ),
              _buildSettingsTile(
                context,
                icon: Icons.contact_support,
                title: 'Contact Support',
                subtitle: 'Get help from our team',
                onTap: () => context.push('/home/settings/support'),
              ),
              _buildSettingsTile(
                context,
                icon: Icons.bug_report,
                title: 'Report a Bug',
                subtitle: 'Help us improve the app',
                onTap: () => context.push('/home/settings/bug-report'),
              ),

              const SizedBox(height: 16),

              // Legal Section
              _buildSectionHeader(context, 'Legal'),
              _buildSettingsTile(
                context,
                icon: Icons.privacy_tip,
                title: 'Privacy Policy',
                onTap: () => context.push('/home/settings/legal-pp'),
              ),
              _buildSettingsTile(
                context,
                icon: Icons.description,
                title: 'Terms of Service',
                onTap: () => context.push('/home/settings/legal-tos'),
              ),

              const SizedBox(height: 16),

              // Actions Section
              _buildSectionHeader(context, 'Actions'),
              _buildSettingsTile(
                context,
                icon: Icons.logout,
                title: 'Logout',
                textColor: theme.colorScheme.primary,
                onTap: () => _showLogoutDialog(context),
              ),
              _buildSettingsTile(
                context,
                icon: Icons.delete_forever,
                title: 'Delete Account',
                textColor: theme.colorScheme.error,
                onTap: () => _showDeleteAccountDialog(context),
              ),

              const SizedBox(height: 32),
            ],
          ),
        );
      },
    );
  }

  Widget _buildProfileHeader(BuildContext context, User user) {
    final color = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 6),
      child: Material(
        color: color.primaryContainer,
        borderRadius: BorderRadius.circular(24),
        child: InkWell(
          onTap: () => context.push('/home/profile'),
          borderRadius: BorderRadius.circular(24),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                UserAvatar(
                  name: user.name,
                  photoUrl: user.profilePhotoUrl,
                  radius: 32,
                  textStyle: const TextStyle(fontSize: 32),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        user.name,
                        style: Theme.of(context).textTheme.titleLarge,
                      ),
                      if (user.email != null)
                        Text(
                          user.email!,
                          style: Theme.of(context).textTheme.bodyMedium,
                        ),
                      if (user.phoneNumber != null && user.email == null)
                        Text(
                          user.phoneNumber!,
                          style: Theme.of(context).textTheme.bodyMedium,
                        ),
                    ],
                  ),
                ),
                const Icon(Icons.arrow_forward_ios, size: 16),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildSectionHeader(BuildContext context, String title) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
      child: Text(
        title,
        style: Theme.of(context).textTheme.titleMedium?.copyWith(
          color: Theme.of(context).colorScheme.primary,
          fontWeight: FontWeight.bold,
        ),
      ),
    );
  }

  Widget _buildSettingsTile(
    BuildContext context, {
    required IconData icon,
    required String title,
    String? subtitle,
    Color? textColor,
    required VoidCallback onTap,
  }) {
    return ListTile(
      leading: Icon(
        icon,
        color: textColor ?? Theme.of(context).colorScheme.primary,
      ),
      title: Text(title, style: TextStyle(color: textColor)),
      subtitle: subtitle != null ? Text(subtitle) : null,
      trailing: const Icon(Icons.arrow_forward_ios, size: 16),
      onTap: onTap,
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
            onPressed: () {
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

  void _showDeleteAccountDialog(BuildContext context) {
    context.push('/home/settings/delete-account');
  }
}
