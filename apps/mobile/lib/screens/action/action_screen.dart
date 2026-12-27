import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/action/action_bloc.dart';
import 'package:flutter_app/blocs/action/action_event.dart';
import 'package:flutter_app/blocs/action/action_state.dart';
import 'package:flutter_app/config/app_config.dart';
import 'package:flutter_app/screens/main/main_layout.dart';
import 'package:flutter_app/screens/ui/ui_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

class ActionScreen extends StatelessWidget {
  const ActionScreen({super.key});

  void _testPushNotification(BuildContext context) {
    context.read<ActionBloc>().add(
      const TestPushNotificationEvent(
        title: 'Test Push Notification',
        body: 'This notification will navigate to the Actions screen!',
        route: '/actions',
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return BlocConsumer<ActionBloc, ActionState>(
      listener: (context, state) {
        if (state is ActionSuccess) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(state.message),
              backgroundColor: Colors.green,
            ),
          );
        } else if (state is ActionError) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(state.message), backgroundColor: Colors.red),
          );
        }
      },
      builder: (context, state) {
        final theme = Theme.of(context);
        final isMobile = MediaQuery.of(context).size.width < 768;
        final isLoading = state is ActionLoading;

        return Scaffold(
          backgroundColor: Colors.transparent,
          appBar: AppBar(
            title: const Text('Actions'),
            leading: isMobile
                ? IconButton(
                    icon: const Icon(Icons.menu),
                    tooltip: 'Open menu',
                    onPressed: () => MainLayout.openDrawer(context),
                  )
                : null,
            automaticallyImplyLeading: false,
          ),
          body: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24.0),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(
                    Icons.bolt,
                    size: 80,
                    color: theme.colorScheme.primary.withValues(alpha: 0.5),
                  ),
                  const SizedBox(height: 24),
                  Text(
                    'Actions Screen',
                    style: theme.textTheme.displayMedium,
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 16),
                  if (AppConfig.sampleActionsEnabled)
                    Text(
                      'This screen is under construction.\nComing soon!',
                      style: theme.textTheme.bodyLarge,
                      textAlign: TextAlign.center,
                    ),
                  const SizedBox(height: 32),
                  if (kDebugMode) ...[
                    const Divider(),
                    const SizedBox(height: 16),
                    Text('Debug Tools', style: theme.textTheme.titleMedium),
                    const SizedBox(height: 16),
                    ElevatedButton.icon(
                      onPressed: isLoading
                          ? null
                          : () => _testPushNotification(context),
                      icon: isLoading
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.notifications),
                      label: Text(
                        isLoading
                            ? 'Sending...'
                            : 'Test Push Notification (5s delay)',
                      ),
                    ),
                    const SizedBox(height: 16),
                    ElevatedButton.icon(
                      onPressed: () => Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (context) => const UIScreen(),
                        ),
                      ),
                      icon: const Icon(Icons.palette),
                      label: const Text('UI Elements Test'),
                    ),
                  ],
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}
