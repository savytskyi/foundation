import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/models/consent_model.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/services/consent_service.dart';
import 'package:flutter_app/widgets/common/custom_app_bar.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

class PrivacyChoicesScreen extends StatelessWidget {
  const PrivacyChoicesScreen({super.key});

  Future<void> _save(BuildContext context, Consent choice) async {
    final messenger = ScaffoldMessenger.of(context);
    final authState = context.read<AuthBloc>().state;
    final isSaved = await ConsentService().save(
      choice,
      user: authState is AuthAuthenticated ? authState.user : null,
      apiClient: context.read<AuthRepository>().apiClient,
    );
    if (isSaved) return;
    messenger
      ..hideCurrentSnackBar()
      ..showSnackBar(
        const SnackBar(
          content: Text(
            'Your choice applies on this device, but we could not save it to '
            'your account. Please try again later.',
          ),
        ),
      );
  }

  @override
  Widget build(BuildContext context) {
    final service = ConsentService();
    return Scaffold(
      appBar: const CustomAppBar(title: 'Privacy choices'),
      body: ListenableBuilder(
        listenable: service,
        builder: (context, _) => ListView(
          children: [
            const Padding(
              padding: EdgeInsets.all(16),
              child: Text(
                'Both are optional and off until you turn them on. The app '
                'works the same without them. You can change your mind here at '
                'any time.',
              ),
            ),
            SwitchListTile(
              title: const Text('Analytics'),
              subtitle: const Text(
                'Helps us understand how the app is used, with a random ID and '
                'your account ID. Never your name, e-mail or phone number.',
              ),
              value: service.analytics,
              onChanged: (value) => _save(
                context,
                Consent(analytics: value, marketing: service.marketing),
              ),
            ),
            SwitchListTile(
              title: const Text('Marketing'),
              subtitle: const Text(
                'Lets us and our advertising partners see which ads led to '
                'sign-ups and purchases.',
              ),
              value: service.marketing,
              onChanged: (value) => _save(
                context,
                Consent(analytics: service.analytics, marketing: value),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
