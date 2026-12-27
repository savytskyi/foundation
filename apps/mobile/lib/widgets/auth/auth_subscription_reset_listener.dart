import 'package:flutter_app/config/app_config.dart';
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/profile/profile_bloc.dart';
import 'package:flutter_app/blocs/profile/profile_event.dart';
import 'package:flutter_app/blocs/store/store_bloc.dart';
import 'package:flutter_app/blocs/store/store_event.dart';
import 'package:flutter_app/blocs/subscription/subscription_bloc.dart';
import 'package:flutter_app/blocs/subscription/subscription_event.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

/// Keeps account data in step with who is signed in: loads it after sign-in,
/// forgets it when the account changes, and refreshes it when the app returns
/// to the foreground, for example after a visit to the store or the bank.
class AuthSubscriptionResetListener extends StatefulWidget {
  final Widget child;

  /// Returning more often than this does not reload anything.
  final Duration minimumRefreshInterval;

  const AuthSubscriptionResetListener({
    super.key,
    required this.child,
    this.minimumRefreshInterval = const Duration(minutes: 1),
  });

  @override
  State<AuthSubscriptionResetListener> createState() =>
      _AuthSubscriptionResetListenerState();
}

class _AuthSubscriptionResetListenerState
    extends State<AuthSubscriptionResetListener> {
  late final AppLifecycleListener _lifecycleListener;
  final Stopwatch _sinceRefresh = Stopwatch()..start();
  String? _userId;

  @override
  void initState() {
    super.initState();
    _lifecycleListener = AppLifecycleListener(onResume: _onResume);
  }

  @override
  void dispose() {
    _lifecycleListener.dispose();
    super.dispose();
  }

  void _onResume() {
    if (_sinceRefresh.elapsed < widget.minimumRefreshInterval) return;
    _sinceRefresh.reset();

    final authBloc = context.read<AuthBloc>();
    final state = authBloc.state;
    if (state is AuthAuthenticated) {
      authBloc.add(const RefreshCurrentUserEvent());
      if (AppConfig.billingEnabled) {
        context.read<SubscriptionBloc>().add(
          LoadUserSubscriptionDataEvent(userId: state.user.id, silent: true),
        );
      }
    } else if (state is AuthError) {
      // The app may have started offline with a session that is still valid.
      authBloc.add(const CheckCurrentUserEvent());
    }
  }

  void _onAuthState(BuildContext context, AuthState state) {
    if (state is AuthUnauthenticated) {
      _userId = null;
      _forgetAccount(context);
    } else if (state is AuthAuthenticated && state.user.id != _userId) {
      if (_userId != null) _forgetAccount(context);
      _userId = state.user.id;
      _sinceRefresh.reset();
      if (AppConfig.billingEnabled) {
        context.read<SubscriptionBloc>().add(
          LoadUserSubscriptionDataEvent(userId: state.user.id),
        );
      }
    }
  }

  void _forgetAccount(BuildContext context) {
    if (AppConfig.billingEnabled) {
      context.read<SubscriptionBloc>().add(const ResetSubscriptionStateEvent());
      context.read<StoreBloc>().add(const StoreResetRequested());
    }
    context.read<ProfileBloc>().add(const ResetProfileEvent());
  }

  @override
  Widget build(BuildContext context) {
    return BlocListener<AuthBloc, AuthState>(
      listener: _onAuthState,
      child: widget.child,
    );
  }
}
