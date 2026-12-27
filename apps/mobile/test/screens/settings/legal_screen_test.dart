import 'package:flutter/material.dart';
import 'package:flutter_app/screens/settings/legal_screen.dart';
import 'package:flutter_test/flutter_test.dart';
// ignore: depend_on_referenced_packages
import 'package:webview_flutter_platform_interface/webview_flutter_platform_interface.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late _FakeWebViewPlatform fakePlatform;
  late WebViewPlatform? originalPlatform;

  setUp(() {
    originalPlatform = WebViewPlatform.instance;
    fakePlatform = _FakeWebViewPlatform();
    WebViewPlatform.instance = fakePlatform;
  });

  tearDown(() {
    if (originalPlatform != null) {
      WebViewPlatform.instance = originalPlatform!;
    }
  });

  Widget buildSubject({required LegalScreenType type, required String title}) {
    return MaterialApp(
      home: LegalScreen(title: title, type: type),
    );
  }

  testWidgets('loads the privacy policy url and hides loading on finish', (
    tester,
  ) async {
    await tester.pumpWidget(
      buildSubject(title: 'Privacy Policy', type: LegalScreenType.privacy),
    );

    expect(find.text('Privacy Policy'), findsOneWidget);
    expect(
      fakePlatform.controller.loadedUri,
      Uri.parse('http://10.0.2.2:3000/api/settings/privacy-policy'),
    );
    expect(fakePlatform.controller.javaScriptMode, JavaScriptMode.disabled);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);

    fakePlatform.navigationDelegate.onPageFinished?.call(
      'http://10.0.2.2:3000/api/settings/privacy-policy',
    );
    await tester.pump();

    expect(find.byType(CircularProgressIndicator), findsNothing);
    expect(find.text('Fake legal webview'), findsOneWidget);
  });

  testWidgets('loads the terms url and reports web resource errors', (
    tester,
  ) async {
    await tester.pumpWidget(
      buildSubject(title: 'Terms of Service', type: LegalScreenType.terms),
    );

    expect(
      fakePlatform.controller.loadedUri,
      Uri.parse('http://10.0.2.2:3000/api/settings/terms-of-service'),
    );
    expect(find.byType(CircularProgressIndicator), findsOneWidget);

    fakePlatform.navigationDelegate.onWebResourceError?.call(
      const WebResourceError(
        errorCode: 500,
        description: 'server unavailable',
        errorType: WebResourceErrorType.connect,
      ),
    );
    await tester.pump();

    expect(find.byType(CircularProgressIndicator), findsNothing);
    expect(find.text('Failed to load Terms of Service'), findsOneWidget);
    await tester.tap(find.text('Try again'));
    await tester.pump();
    expect(fakePlatform.controller.loadCount, 2);
    expect(find.text('Failed to load Terms of Service'), findsNothing);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
  });

  testWidgets('shows loading again when a new page starts', (tester) async {
    await tester.pumpWidget(
      buildSubject(title: 'Privacy Policy', type: LegalScreenType.privacy),
    );

    fakePlatform.navigationDelegate.onPageFinished?.call(
      'http://10.0.2.2:3000/api/settings/privacy-policy',
    );
    await tester.pump();
    expect(find.byType(CircularProgressIndicator), findsNothing);

    fakePlatform.navigationDelegate.onPageStarted?.call(
      'https://example.com/privacy#section',
    );
    await tester.pump();

    expect(find.byType(CircularProgressIndicator), findsOneWidget);
  });
}

class _FakeWebViewPlatform extends WebViewPlatform {
  late final _FakeWebViewController controller;
  late final _FakeNavigationDelegate navigationDelegate;

  @override
  PlatformNavigationDelegate createPlatformNavigationDelegate(
    PlatformNavigationDelegateCreationParams params,
  ) {
    navigationDelegate = _FakeNavigationDelegate(params);
    return navigationDelegate;
  }

  @override
  PlatformWebViewController createPlatformWebViewController(
    PlatformWebViewControllerCreationParams params,
  ) {
    controller = _FakeWebViewController(params);
    return controller;
  }

  @override
  PlatformWebViewWidget createPlatformWebViewWidget(
    PlatformWebViewWidgetCreationParams params,
  ) {
    return _FakeWebViewWidget(params);
  }
}

class _FakeWebViewController extends PlatformWebViewController {
  _FakeWebViewController(super.params) : super.implementation();

  Uri? loadedUri;
  int loadCount = 0;
  JavaScriptMode? javaScriptMode;
  PlatformNavigationDelegate? navigationDelegate;

  @override
  Future<void> setJavaScriptMode(JavaScriptMode javaScriptMode) async {
    this.javaScriptMode = javaScriptMode;
  }

  @override
  Future<void> setPlatformNavigationDelegate(
    PlatformNavigationDelegate handler,
  ) async {
    navigationDelegate = handler;
  }

  @override
  Future<void> loadRequest(LoadRequestParams params) async {
    loadCount++;
    loadedUri = params.uri;
  }
}

class _FakeNavigationDelegate extends PlatformNavigationDelegate {
  _FakeNavigationDelegate(super.params) : super.implementation();

  PageEventCallback? onPageStarted;
  PageEventCallback? onPageFinished;
  WebResourceErrorCallback? onWebResourceError;

  @override
  Future<void> setOnHttpError(HttpResponseErrorCallback onHttpError) async {}

  @override
  Future<void> setOnPageStarted(PageEventCallback onPageStarted) async {
    this.onPageStarted = onPageStarted;
  }

  @override
  Future<void> setOnPageFinished(PageEventCallback onPageFinished) async {
    this.onPageFinished = onPageFinished;
  }

  @override
  Future<void> setOnWebResourceError(
    WebResourceErrorCallback onWebResourceError,
  ) async {
    this.onWebResourceError = onWebResourceError;
  }
}

class _FakeWebViewWidget extends PlatformWebViewWidget {
  _FakeWebViewWidget(super.params) : super.implementation();

  @override
  Widget build(BuildContext context) {
    return const ColoredBox(
      color: Colors.white,
      child: Center(child: Text('Fake legal webview')),
    );
  }
}
