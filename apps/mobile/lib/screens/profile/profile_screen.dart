import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/profile/profile_bloc.dart';
import 'package:flutter_app/blocs/profile/profile_event.dart';
import 'package:flutter_app/blocs/profile/profile_state.dart';
import 'package:flutter_app/widgets/profile/state_widgets/profile_error_widget.dart';
import 'package:flutter_app/widgets/profile/state_widgets/profile_loaded_widget.dart';
import 'package:flutter_app/widgets/profile/state_widgets/profile_loading_widget.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});

  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  @override
  void initState() {
    super.initState();
    _loadProfile();
  }

  void _loadProfile() {
    final authState = context.read<AuthBloc>().state;
    if (authState is AuthAuthenticated) {
      context.read<ProfileBloc>().add(
        LoadUserProfileEvent(userId: authState.user.id),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<ProfileBloc, ProfileState>(
      builder: (context, state) {
        if (state is ProfileLoading) {
          return const ProfileLoadingWidget();
        }
        if (state is ProfileLoaded) {
          return ProfileLoadedWidget(user: state.user);
        }
        if (state is ProfileError) {
          return ProfileErrorWidget(
            message: state.message,
            onRetry: _loadProfile,
          );
        }
        return const SizedBox.shrink();
      },
    );
  }
}
