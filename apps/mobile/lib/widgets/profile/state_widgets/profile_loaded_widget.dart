import 'package:flutter/material.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/widgets/common/custom_app_bar.dart';
import 'package:flutter_app/widgets/common/user_avatar.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';

class ProfileLoadedWidget extends StatelessWidget {
  final User user;

  const ProfileLoadedWidget({super.key, required this.user});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Scaffold(
      appBar: CustomAppBar(
        title: 'Profile',
        actions: [
          IconButton(
            icon: const Icon(Icons.edit),
            tooltip: 'Edit profile',
            onPressed: () => context.go('/home/profile/edit'),
          ),
        ],
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Profile Photo Section
            Center(
              child: Stack(
                children: [
                  UserAvatar(
                    name: user.name,
                    photoUrl: user.profilePhotoUrl,
                    radius: 60,
                    textStyle: const TextStyle(fontSize: 48),
                  ),
                  Positioned(
                    bottom: 0,
                    right: 0,
                    child: CircleAvatar(
                      backgroundColor: theme.colorScheme.primary,
                      radius: 20,
                      child: IconButton(
                        icon: const Icon(Icons.camera_alt, size: 20),
                        tooltip: 'Change profile photo',
                        color: Colors.white,
                        onPressed: () => context.go('/home/profile/edit'),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 32),

            // User Information
            _buildInfoSection(
              context,
              title: 'Basic Information',
              children: [
                _buildInfoRow('Name', user.name),
                if (user.bio != null && user.bio!.isNotEmpty)
                  _buildInfoRow('Bio', user.bio!),
                if (user.birthdate != null)
                  _buildInfoRow(
                    'Birthday',
                    DateFormat('MMMM d, yyyy').format(user.birthdate!),
                  ),
              ],
            ),

            const SizedBox(height: 24),

            // Contact Information
            _buildInfoSection(
              context,
              title: 'Contact Information',
              children: [
                if (user.email != null)
                  _buildInfoRow(
                    'Email',
                    user.email!,
                    isVerified: user.emailVerified,
                    onVerify: !user.emailVerified
                        ? () {
                            context.go('/home/verify-email');
                          }
                        : null,
                  ),
                if (user.phoneNumber != null)
                  _buildInfoRow('Phone', user.phoneNumber!, isVerified: true),
              ],
            ),

            const SizedBox(height: 24),

            // Account Information
            _buildInfoSection(
              context,
              title: 'Account Information',
              children: [
                _buildInfoRow(
                  'Email verified',
                  user.emailVerified ? 'Yes' : 'No',
                ),
                if (user.emailVerifiedAt != null)
                  _buildInfoRow(
                    'Verified on',
                    DateFormat(
                      'MMM d, yyyy at h:mm a',
                    ).format(user.emailVerifiedAt!),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildInfoSection(
    BuildContext context, {
    required String title,
    required List<Widget> children,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: Theme.of(
            context,
          ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(children: children),
          ),
        ),
      ],
    );
  }

  Widget _buildInfoRow(
    String label,
    String value, {
    bool isVerified = false,
    VoidCallback? onVerify,
  }) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 100,
            child: Text(
              label,
              style: const TextStyle(
                fontWeight: FontWeight.w600,
                color: Colors.grey,
              ),
            ),
          ),
          Expanded(
            child: Row(
              children: [
                Expanded(
                  child: Text(value, style: const TextStyle(fontSize: 16)),
                ),
                if (label == 'Email') ...[
                  const SizedBox(width: 8),
                  if (isVerified)
                    const Icon(Icons.verified, color: Colors.green, size: 20)
                  else if (onVerify != null)
                    TextButton(
                      onPressed: onVerify,
                      child: const Text('Verify'),
                    ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
