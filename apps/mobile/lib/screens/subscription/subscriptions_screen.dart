// This file has been migrated to use Bloc instead of Riverpod
// The new implementation is in bloc_subscriptions_screen.dart
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/screens/subscription/bloc_subscriptions_screen.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

class SubscriptionsScreen extends StatelessWidget {
  const SubscriptionsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final authState = context.read<AuthBloc>().state;
    final userId = authState is AuthAuthenticated ? authState.user.id : '';
    return BlocSubscriptionsScreen(userId: userId);
  }
}
