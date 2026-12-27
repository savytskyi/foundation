import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:webview_flutter/webview_flutter.dart';

/// Shows the backend's human verification page and reports its token.
class TurnstileVerificationWidget extends StatefulWidget {
  final ValueChanged<String> onTokenChanged;
  final int resetSignal;

  const TurnstileVerificationWidget({
    super.key,
    required this.onTokenChanged,
    required this.resetSignal,
  });

  static Future<String?> requestToken(BuildContext context) =>
      showDialog<String>(
        context: context,
        barrierDismissible: false,
        builder: (_) => const _TurnstileChallengeDialog(),
      );

  @override
  State<TurnstileVerificationWidget> createState() =>
      _TurnstileVerificationWidgetState();
}

class _TurnstileVerificationWidgetState
    extends State<TurnstileVerificationWidget> {
  String? _token;

  @override
  void didUpdateWidget(covariant TurnstileVerificationWidget oldWidget) {
    super.didUpdateWidget(oldWidget);

    if (oldWidget.resetSignal != widget.resetSignal) {
      setState(() {
        _token = null;
      });
    }
  }

  Future<void> _openChallenge() async {
    try {
      final token = await TurnstileVerificationWidget.requestToken(context);

      if (!mounted || token == null || token.isEmpty) {
        return;
      }

      setState(() {
        _token = token;
      });
      widget.onTokenChanged(token);
    } catch (e) {
      AppLogger.logError('TurnstileVerificationWidget._openChallenge', e);
      if (!mounted) {
        return;
      }

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Unable to load human verification')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    if (!PlatformHelper.canUsePhoneLogin) {
      return Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: theme.colorScheme.errorContainer,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Text(
          'Phone sign-in is not available on this platform.',
          style: TextStyle(color: theme.colorScheme.onErrorContainer),
        ),
      );
    }

    final isVerified = _token != null && _token!.isNotEmpty;

    return OutlinedButton.icon(
      onPressed: _openChallenge,
      icon: Icon(isVerified ? Icons.verified_user : Icons.shield_outlined),
      label: Text(
        isVerified
            ? 'Human verification complete'
            : 'Complete human verification',
      ),
    );
  }
}

class _TurnstileChallengeDialog extends StatefulWidget {
  const _TurnstileChallengeDialog();

  @override
  State<_TurnstileChallengeDialog> createState() =>
      _TurnstileChallengeDialogState();
}

class _TurnstileChallengeDialogState extends State<_TurnstileChallengeDialog> {
  WebViewController? _controller;

  @override
  void initState() {
    super.initState();
    if (WebViewPlatform.instance == null) return;

    final page = Uri.parse('${BlocProviders.apiBaseUrl}/api/auth/turnstile');
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..addJavaScriptChannel(
        'TurnstileChannel',
        onMessageReceived: (message) {
          if (mounted && message.message.isNotEmpty) {
            Navigator.of(context).pop(message.message);
          }
        },
      )
      ..setNavigationDelegate(
        NavigationDelegate(
          // The server answers 404 when it has no Turnstile keys.
          onHttpError: (error) {
            if (error.request?.uri.path == page.path) _fail();
          },
          onWebResourceError: (error) {
            if (error.isForMainFrame ?? false) _fail();
          },
          // The page never leaves itself. Cloudflare's widget is an iframe.
          onNavigationRequest: (request) =>
              !request.isMainFrame || request.url == page.toString()
              ? NavigationDecision.navigate
              : NavigationDecision.prevent,
        ),
      );
    _controller!.loadRequest(page).catchError((Object error) {
      AppLogger.logError('TurnstileChallengeDialog', error);
      _fail();
    });
  }

  void _fail() {
    if (!mounted) return;
    ScaffoldMessenger.maybeOf(context)?.showSnackBar(
      const SnackBar(
        content: Text(
          'Human verification is not available. Use another sign-in method or '
          'try again later.',
        ),
      ),
    );
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      insetPadding: const EdgeInsets.all(20),
      child: SizedBox(
        width: 420,
        height: 360,
        child: Column(
          children: [
            AppBar(
              title: const Text('Human Verification'),
              automaticallyImplyLeading: false,
              actions: [
                IconButton(
                  icon: const Icon(Icons.close),
                  tooltip: 'Close',
                  onPressed: () => Navigator.of(context).pop(),
                ),
              ],
            ),
            Expanded(
              child: _controller == null
                  ? const Center(
                      child: Text('Human verification is unavailable.'),
                    )
                  : WebViewWidget(controller: _controller!),
            ),
          ],
        ),
      ),
    );
  }
}
