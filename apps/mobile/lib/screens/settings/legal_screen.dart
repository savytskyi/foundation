// lib/screens/settings/legal_screen.dart
import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:flutter_app/widgets/common/custom_app_bar.dart';
import 'package:webview_flutter/webview_flutter.dart';

enum LegalScreenType { privacy, terms }

class LegalScreen extends StatefulWidget {
  final String title;
  final LegalScreenType type;

  const LegalScreen({super.key, required this.title, required this.type});

  @override
  State<LegalScreen> createState() => _LegalScreenState();
}

class _LegalScreenState extends State<LegalScreen> {
  late final WebViewController _controller;
  late final Uri _document;
  Uri? _mainPage;
  bool _isLoading = true;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    final settings = BlocProviders.settingsRepository;
    _document = Uri.parse(
      widget.type == LegalScreenType.privacy
          ? settings.getPrivacyPolicyUrl()
          : settings.getTermsOfServiceUrl(),
    );
    _initializeWebView();
  }

  void _initializeWebView() {
    _controller = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.disabled)
      ..setNavigationDelegate(
        NavigationDelegate(
          onPageStarted: (String url) {
            if (!mounted) return;
            _mainPage = Uri.tryParse(url);
            setState(() {
              _isLoading = true;
            });
          },
          onPageFinished: (String url) {
            if (!mounted) return;
            setState(() {
              _isLoading = false;
            });
          },
          onWebResourceError: (WebResourceError error) {
            if (error.isForMainFrame != false) _showFailure();
          },
          onHttpError: (HttpResponseError error) {
            final uri = error.request?.uri;
            if (uri == null || uri == _document || uri == _mainPage) {
              _showFailure();
            }
          },
        ),
      );

    _controller.loadRequest(_document);
  }

  void _showFailure() {
    if (!mounted) return;
    setState(() {
      _isLoading = false;
      _failed = true;
    });
  }

  void _retry() {
    setState(() {
      _isLoading = true;
      _failed = false;
    });
    _controller.loadRequest(_document);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: CustomAppBar(title: widget.title),
      body: Stack(
        children: [
          if (!_failed) WebViewWidget(controller: _controller),
          if (_failed)
            Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text('Failed to load ${widget.title}'),
                  TextButton(onPressed: _retry, child: const Text('Try again')),
                ],
              ),
            ),
          if (_isLoading) const Center(child: CircularProgressIndicator()),
        ],
      ),
    );
  }
}
