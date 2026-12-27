import 'dart:async';
import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/action/action_bloc.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/config/app_config.dart';
import 'package:flutter_app/screens/action/action_screen.dart'
    show ActionScreen;
import 'package:flutter_app/screens/auth/email_verification_screen.dart';
import 'package:flutter_app/screens/auth/forgot_password_screen.dart';
import 'package:flutter_app/screens/auth/login_home_screen.dart';
import 'package:flutter_app/screens/auth/bloc_login_screen.dart';
import 'package:flutter_app/screens/auth/phone_verification_screen.dart';
import 'package:flutter_app/screens/auth/reset_password_screen.dart';
import 'package:flutter_app/screens/call/call_screen.dart';
import 'package:flutter_app/screens/auth/signup_screen.dart';
import 'package:flutter_app/screens/chat/chat_screen.dart';
import 'package:flutter_app/screens/main/main_layout.dart';
import 'package:flutter_app/screens/main/main_tab_screen.dart';
import 'package:flutter_app/screens/home/home_screen.dart';
import 'package:flutter_app/screens/profile/edit_profile_screen.dart';
import 'package:flutter_app/screens/profile/profile_screen.dart';
import 'package:flutter_app/screens/settings/delete_account_screen.dart';
import 'package:flutter_app/screens/settings/faq_screen.dart';
import 'package:flutter_app/screens/settings/legal_screen.dart';
import 'package:flutter_app/screens/settings/privacy_choices_screen.dart';
import 'package:flutter_app/screens/settings/settings_screen.dart';
import 'package:flutter_app/screens/settings/support_screen.dart';
import 'package:flutter_app/screens/store/store_screen.dart';
import 'package:flutter_app/screens/subscription/add_payment_screen.dart';
import 'package:flutter_app/screens/subscription/payments_list_screen.dart';
import 'package:flutter_app/screens/subscription/subscriptions_screen.dart';
import 'package:flutter_app/services/deeplink_parser.dart';
import 'package:flutter_app/services/call_service.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:go_router/go_router.dart';

class AppRouter {
  late final GoRouter router;
  late final AuthRouterNotifier _authNotifier;
  final GlobalKey<NavigatorState> navigatorKey = GlobalKey<NavigatorState>();

  AppRouter(BuildContext context) {
    final authBloc = context.read<AuthBloc>();
    _authNotifier = AuthRouterNotifier(authBloc);
    final deeplinkParser = DeeplinkParser();
    Widget actions() => BlocProvider<ActionBloc>(
      create: (_) => ActionBloc(apiClient: BlocProviders.apiClient),
      child: const ActionScreen(),
    );

    // Where a signed-out user wanted to go, so that sign-in can continue there.
    String? pendingLocation;
    var wasLoggedIn = false;

    router = GoRouter(
      navigatorKey: navigatorKey,
      initialLocation: '/',
      refreshListenable: _authNotifier,
      redirect: (context, state) {
        final location = state.uri.toString();
        final path = state.uri.path;
        if (state.uri.hasScheme) {
          return deeplinkParser.parseDeeplinkToRoute(state.uri) ?? '/';
        }
        if (DeeplinkParser.isDisabledBillingPath(path)) return '/';

        final authState = context.read<AuthBloc>().state;
        final isLoggedIn = authState is AuthAuthenticated;
        final hasLoggedOut = wasLoggedIn && !isLoggedIn;
        wasLoggedIn = isLoggedIn;

        final isAuthRoute = path.startsWith('/auth');
        final isPasswordResetRoute = path.startsWith('/auth/reset-password');
        final isEmailVerificationRoute = path.startsWith('/auth/verify-email');
        final isRootRoute = path == '/';

        if (!isLoggedIn && !isAuthRoute && !isRootRoute) {
          // After a logout the next user must not land on this page.
          pendingLocation = hasLoggedOut ? null : location;
          return '/auth';
        }

        if (isLoggedIn &&
            ((isAuthRoute &&
                    !isPasswordResetRoute &&
                    !isEmailVerificationRoute) ||
                isRootRoute)) {
          final destination = pendingLocation ?? '/home';
          pendingLocation = null;
          return destination;
        }

        return null;
      },
      routes: [
        if (AppConfig.callsEnabled)
          GoRoute(
            path: '/call',
            builder: (context, state) {
              final args = state.extra;
              if (args is CallScreenArgs) {
                return CallScreen(args: args);
              }
              return const Scaffold(
                body: Center(child: Text('Missing call details')),
              );
            },
          ),
        // Auth routes (no layout)
        GoRoute(
          path: '/auth',
          builder: (context, state) => const LoginHomeScreen(),
          routes: [
            GoRoute(
              path: 'login',
              builder: (context, state) => const BlocLoginScreen(),
            ),
            GoRoute(
              path: 'signup',
              builder: (context, state) => const SignupScreen(),
            ),
            GoRoute(
              path: 'forgot-password',
              builder: (context, state) => const ForgotPasswordScreen(),
            ),
            GoRoute(
              path: 'privacy-choices',
              builder: (context, state) => const PrivacyChoicesScreen(),
            ),
            GoRoute(
              path: 'reset-password/:uid/:token',
              builder: (context, state) {
                final uid = state.pathParameters['uid'] ?? '';
                final token = state.pathParameters['token'] ?? '';
                return ResetPasswordScreen(uid: uid, token: token);
              },
            ),
            GoRoute(
              path: 'verify-email',
              builder: (context, state) {
                final token = state.uri.queryParameters['token'];
                return EmailVerificationScreen(token: token);
              },
            ),
            GoRoute(
              path: 'verify-phone',
              builder: (context, state) {
                final phone = state.uri.queryParameters['phone'] ?? '';
                final name = state.uri.queryParameters['name'] ?? '';
                final isRegistration =
                    state.uri.queryParameters['isRegistration'] == 'true';
                return PhoneVerificationScreen(
                  phoneNumber: phone,
                  name: name.isNotEmpty ? name : null,
                  isRegistration: isRegistration,
                );
              },
            ),
          ],
        ),

        // App routes with layout
        ShellRoute(
          builder: (context, state, child) => MainLayout(child: child),
          routes: [
            // Tab routes (show bottom nav on mobile)
            GoRoute(
              path: '/home',
              builder: (context, state) {
                final isMobile = MediaQuery.of(context).size.width < 768;
                if (isMobile) {
                  return MainTabScreen(actionScreen: actions());
                } else {
                  return const HomeScreen();
                }
              },
            ),
            GoRoute(
              path: '/actions',
              redirect: (_, _) =>
                  AppConfig.sampleActionsEnabled || kDebugMode ? null : '/home',
              builder: (context, state) {
                final isMobile = MediaQuery.of(context).size.width < 768;
                if (isMobile && AppConfig.sampleActionsEnabled) {
                  return MainTabScreen(
                    initialIndex: 1,
                    actionScreen: actions(),
                  );
                } else {
                  return actions();
                }
              },
            ),
            GoRoute(
              path: '/settings',
              builder: (context, state) {
                final isMobile = MediaQuery.of(context).size.width < 768;
                if (isMobile) {
                  return MainTabScreen(
                    initialIndex: MainTabScreen.settingsIndex,
                    actionScreen: actions(),
                  );
                } else {
                  return const SettingsScreen();
                }
              },
            ),

            // Other routes
            if (AppConfig.chatEnabled)
              GoRoute(
                path: '/home/chat',
                builder: (context, state) => const ChatScreen(),
              ),
            if (AppConfig.billingEnabled)
              GoRoute(
                path: '/home/subscriptions',
                builder: (context, state) => const SubscriptionsScreen(),
              ),
            if (AppConfig.billingEnabled)
              GoRoute(
                path: '/home/store',
                builder: (context, state) {
                  final authState = context.read<AuthBloc>().state;
                  final userId = authState is AuthAuthenticated
                      ? authState.user.id
                      : '';
                  return StoreScreen(userId: userId);
                },
              ),
            if (AppConfig.billingEnabled)
              GoRoute(
                path: '/home/payments',
                builder: (context, state) => const PaymentsListScreen(),
              ),
            if (AppConfig.billingEnabled)
              GoRoute(
                path: '/home/payments/add',
                builder: (context, state) => const AddPaymentScreen(),
              ),

            GoRoute(
              path: '/home/profile',
              builder: (context, state) => ProfileScreen(),
              routes: [
                GoRoute(
                  path: 'edit',
                  builder: (context, state) => const EditProfileScreen(),
                ),
              ],
            ),

            // Settings sub-routes
            GoRoute(
              path: '/home/settings/faq',
              builder: (context, state) => const FAQScreen(),
            ),
            GoRoute(
              path: '/home/settings/support',
              builder: (context, state) =>
                  const SupportScreen(isBugReport: false),
            ),
            GoRoute(
              path: '/home/settings/bug-report',
              builder: (context, state) =>
                  const SupportScreen(isBugReport: true),
            ),
            GoRoute(
              path: '/home/settings/delete-account',
              builder: (context, state) => const DeleteAccountScreen(),
            ),
            GoRoute(
              path: '/home/settings/privacy-choices',
              builder: (context, state) => const PrivacyChoicesScreen(),
            ),
            GoRoute(
              path: '/home/settings/legal-tos',
              builder: (context, state) => const LegalScreen(
                title: "Terms of Service",
                type: LegalScreenType.terms,
              ),
            ),
            GoRoute(
              path: '/home/settings/legal-pp',
              builder: (context, state) => const LegalScreen(
                title: "Privacy Policy",
                type: LegalScreenType.privacy,
              ),
            ),

            // Email verification
            GoRoute(
              path: '/home/verify-email',
              builder: (context, state) {
                final token = state.uri.queryParameters['token'];
                return EmailVerificationScreen(token: token);
              },
            ),
          ],
        ),

        GoRoute(
          path: '/',
          redirect: (context, state) {
            final authState = context.read<AuthBloc>().state;
            final isLoggedIn = authState is AuthAuthenticated;
            return isLoggedIn ? '/home' : '/auth';
          },
        ),
      ],
      errorBuilder: (context, state) => Scaffold(
        body: Center(child: Text('Route not found: ${state.uri.toString()}')),
      ),
    );
  }

  void dispose() {
    router.dispose();
    _authNotifier.dispose();
  }
}

class AuthRouterNotifier extends ChangeNotifier {
  late final StreamSubscription _authSubscription;

  AuthRouterNotifier(AuthBloc authBloc) {
    _authSubscription = authBloc.stream.listen((_) {
      notifyListeners();
    });
  }

  @override
  void dispose() {
    _authSubscription.cancel();
    super.dispose();
  }
}
