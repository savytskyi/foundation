import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/utils/error_handler.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:google_sign_in_platform_interface/google_sign_in_platform_interface.dart';

import 'google_web_sign_in_renderer_stub.dart'
    if (dart.library.js_interop) 'google_web_sign_in_renderer.dart';

class GoogleWebSignInButton extends StatefulWidget {
  const GoogleWebSignInButton({
    super.key,
    required this.clientId,
    this.renderButton = renderGoogleButton,
  });

  final String clientId;
  final Widget Function() renderButton;

  @override
  State<GoogleWebSignInButton> createState() => _GoogleWebSignInButtonState();
}

class _GoogleWebSignInButtonState extends State<GoogleWebSignInButton> {
  // GIS is initialized once per page. The build-time client ID stays the same
  // when the user navigates between sign-in and sign-up.
  static final _initializations = Expando<Future<void>>();
  late final Future<void> _initialized;
  StreamSubscription<GoogleSignInUserData?>? _subscription;

  @override
  void initState() {
    super.initState();
    final platform = GoogleSignInPlatform.instance;
    _subscription = platform.userDataEvents?.listen(_onCredential);
    _initialized = _initializations[platform] ??= platform.initWithParams(
      SignInInitParameters(clientId: widget.clientId),
    );
  }

  void _onCredential(GoogleSignInUserData? credential) {
    // A previous auth route can still be mounted below the visible button.
    if (!mounted ||
        credential == null ||
        ModalRoute.isCurrentOf(context) == false) {
      return;
    }
    final idToken = credential.idToken;
    if (idToken == null || idToken.isEmpty) {
      ErrorHandler.showError(context, 'Google sign-in returned no ID token.');
      return;
    }
    context.read<AuthBloc>().add(LoginWithGoogleEvent(idToken: idToken));
  }

  @override
  void dispose() {
    unawaited(_subscription?.cancel());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<void>(
    future: _initialized,
    builder: (context, snapshot) {
      if (snapshot.hasError) {
        return const Text('Google sign-in is unavailable.');
      }
      if (snapshot.connectionState != ConnectionState.done) {
        return const Text('Loading Google sign-in…');
      }
      return widget.renderButton();
    },
  );
}
