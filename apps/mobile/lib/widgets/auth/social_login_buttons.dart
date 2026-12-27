import 'dart:convert';
import 'dart:math';

import 'package:crypto/crypto.dart' show sha256;
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/config/app_constants.dart' show APIKeys;
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/utils/error_handler.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:flutter_facebook_auth/flutter_facebook_auth.dart';
import 'package:sign_in_with_apple/sign_in_with_apple.dart';
import 'package:flutter_app/utils/app_logger.dart' show AppLogger;

import 'google_web_sign_in_button.dart';

const _socialNonceCharset =
    '0123456789ABCDEFGHIJKLMNOPQRSTUVXYZabcdefghijklmnopqrstuvwxyz-._';

String _generateSocialNonce([int length = 32]) {
  final random = Random.secure();
  return List.generate(
    length,
    (_) => _socialNonceCharset[random.nextInt(_socialNonceCharset.length)],
  ).join();
}

class SocialLoginButtons extends StatefulWidget {
  final bool isSignUp;

  const SocialLoginButtons({super.key, this.isSignUp = false});

  @override
  State<SocialLoginButtons> createState() => _SocialLoginButtonsState();
}

class _SocialLoginButtonsState extends State<SocialLoginButtons> {
  bool _appleAvailable = false;

  @override
  void initState() {
    super.initState();
    final repository = context.read<AuthRepository?>();
    if (repository != null && PlatformHelper.canUseAppleSignIn) {
      _loadAppleAvailability(repository);
    }
  }

  Future<void> _loadAppleAvailability(AuthRepository repository) async {
    final platform = PlatformHelper.isApple ? 'native' : 'web';
    try {
      final config = await repository.apiClient.get('/api/auth/apple');
      if (mounted && config is Map && config[platform] == true) {
        setState(() => _appleAvailable = true);
      }
    } on ApiException {
      // Older or unreachable APIs leave Apple hidden.
    }
  }

  @override
  Widget build(BuildContext context) {
    return BlocListener<AuthBloc, AuthState>(
      listener: (context, state) {
        if (state is AuthError) {
          ErrorHandler.showError(context, state.message);
        }
      },
      child: BlocBuilder<AuthBloc, AuthState>(
        builder: (context, state) {
          if (state is AuthLoading) {
            return const Center(child: CircularProgressIndicator());
          }

          final socialButtons = <Widget>[
            if (PlatformHelper.canUseGoogleSignIn)
              if (PlatformHelper.isWeb)
                GoogleWebSignInButton(
                  clientId: APIKeys.googleWebClientId.trim(),
                )
              else
                GoogleSignInButton(isSignUp: widget.isSignUp),
            if (_appleAvailable) AppleSignInButton(isSignUp: widget.isSignUp),
            if (PlatformHelper.canUseFacebookLogin)
              FacebookSignInButton(isSignUp: widget.isSignUp),
          ];

          if (socialButtons.isEmpty) {
            return const SizedBox.shrink();
          }

          return Column(
            children: [
              Text(
                widget.isSignUp ? 'Sign up with' : 'Sign in with',
                style: Theme.of(context).textTheme.bodyLarge,
              ),

              const SizedBox(height: 16.0),

              Wrap(
                alignment: WrapAlignment.center,
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: 16,
                runSpacing: 12,
                children: socialButtons,
              ),
            ],
          );
        },
      ),
    );
  }
}

class GoogleSignInButton extends StatelessWidget {
  final bool isSignUp;

  const GoogleSignInButton({super.key, required this.isSignUp});

  Future<void> _signInWithGoogle(BuildContext context) async {
    try {
      final webClientId = APIKeys.googleWebClientId.trim();
      final GoogleSignIn googleSignIn = GoogleSignIn(
        scopes: ['email', 'profile'],
        // Android returns no ID token without it.
        serverClientId: PlatformHelper.isAndroid ? webClientId : null,
      );

      await googleSignIn.signOut();
      final GoogleSignInAccount? googleUser = await googleSignIn.signIn();

      if (googleUser != null) {
        final GoogleSignInAuthentication googleAuth =
            await googleUser.authentication;

        if (googleAuth.idToken != null) {
          if (context.mounted) {
            context.read<AuthBloc>().add(
              LoginWithGoogleEvent(idToken: googleAuth.idToken!),
            );
          }
        } else {
          throw Exception('Failed to obtain Google ID token');
        }
      }
    } catch (e) {
      AppLogger.logError('GoogleSignIn', e);
      if (context.mounted) {
        ErrorHandler.showError(
          context,
          'Google sign-in failed: ${describeError(e)}',
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: 'Continue with Google',
      child: InkWell(
        key: const Key('google_sign_in'),
        onTap: () => _signInWithGoogle(context),
        borderRadius: BorderRadius.circular(50),
        child: Image.asset(
          PlatformHelper.isApple
              ? 'assets/images/google_signin_ios.png'
              : 'assets/images/google_signin_android-web.png',
          width: 60,
          height: 60,
          fit: BoxFit.contain,
          excludeFromSemantics: true,
        ),
      ),
    );
  }
}

class AppleSignInButton extends StatelessWidget {
  final bool isSignUp;

  const AppleSignInButton({super.key, required this.isSignUp});

  Future<void> _signInWithApple(BuildContext context) async {
    try {
      final nonce = _generateSocialNonce();
      final usesWebAppleFlow = PlatformHelper.isWeb || PlatformHelper.isAndroid;
      final webAuthOptions = usesWebAppleFlow
          ? WebAuthenticationOptions(
              clientId: APIKeys.appleSIWAServiceId,
              redirectUri: Uri.parse(APIKeys.appleSIWARedirectURI),
            )
          : null;
      String? state;
      if (PlatformHelper.isAndroid) {
        state = 'android:$nonce';
      } else if (usesWebAppleFlow) {
        // Web-only Apple flow; Android and native iOS are covered in widget tests.
        // coverage:ignore-start
        state = 'nonce:$nonce';
        // coverage:ignore-end
      }

      final credential = await SignInWithApple.getAppleIDCredential(
        scopes: [
          AppleIDAuthorizationScopes.email,
          AppleIDAuthorizationScopes.fullName,
        ],
        webAuthenticationOptions: webAuthOptions,
        // Apple only sees the hash. The backend gets the raw value and
        // compares the hashes, so an intercepted token cannot be replayed.
        nonce: sha256.convert(utf8.encode(nonce)).toString(),
        state: state,
      );

      if (credential.identityToken != null) {
        String? name;
        if (credential.givenName != null || credential.familyName != null) {
          name = '${credential.givenName ?? ''} ${credential.familyName ?? ''}'
              .trim();
        }

        if (context.mounted) {
          context.read<AuthBloc>().add(
            LoginWithAppleEvent(
              idToken: credential.identityToken!,
              nonce: nonce,
              name: name,
            ),
          );
        }
      } else {
        throw Exception('Failed to obtain Apple ID token');
      }
    } on SignInWithAppleAuthorizationException catch (e) {
      if (e.code == AuthorizationErrorCode.canceled) return;
      AppLogger.logError('AppleSignIn', e);
      if (context.mounted) {
        ErrorHandler.showError(context, 'Apple sign-in failed: ${e.message}');
      }
    } catch (e) {
      AppLogger.logError('AppleSignIn', e);
      if (context.mounted) {
        ErrorHandler.showError(
          context,
          'Apple sign-in failed: ${describeError(e)}',
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: 'Continue with Apple',
      child: InkWell(
        key: const Key('apple_sign_in'),
        onTap: () => _signInWithApple(context),
        borderRadius: BorderRadius.circular(50),
        child: Container(
          width: 60,
          height: 60,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: Colors.black,
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.1),
                blurRadius: 8,
                offset: const Offset(0, 4),
              ),
            ],
          ),
          child: const Center(
            child: Icon(Icons.apple, color: Colors.white, size: 28),
          ),
        ),
      ),
    );
  }
}

class FacebookSignInButton extends StatelessWidget {
  final bool isSignUp;

  const FacebookSignInButton({super.key, required this.isSignUp});

  Future<void> _signInWithFacebook(BuildContext context) async {
    try {
      final nonce = _generateSocialNonce();
      final LoginResult result = await FacebookAuth.instance.login(
        permissions: ['email', 'public_profile'],
        nonce: sha256.convert(utf8.encode(nonce)).toString(),
      );

      if (result.status == LoginStatus.success) {
        final AccessToken accessToken = result.accessToken!;

        if (context.mounted) {
          context.read<AuthBloc>().add(
            LoginWithFacebookEvent(
              accessToken: accessToken.tokenString,
              nonce: accessToken is LimitedToken ? nonce : null,
            ),
          );
        }
      } else if (result.status == LoginStatus.cancelled) {
        AppLogger.logDebug('Facebook login cancelled by user');
      } else {
        throw Exception('Facebook login failed: ${result.message}');
      }
    } catch (e) {
      AppLogger.logError('FacebookSignIn', e);
      if (context.mounted) {
        ErrorHandler.showError(
          context,
          'Facebook sign-in failed: ${describeError(e)}',
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: 'Continue with Facebook',
      child: InkWell(
        key: const Key('facebook_sign_in'),
        onTap: () => _signInWithFacebook(context),
        borderRadius: BorderRadius.circular(50),
        child: Container(
          width: 60,
          height: 60,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: const Color(0xFF1877F2),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.1),
                blurRadius: 8,
                offset: const Offset(0, 4),
              ),
            ],
          ),
          child: const Center(
            child: Icon(Icons.facebook, color: Colors.white, size: 28),
          ),
        ),
      ),
    );
  }
}
