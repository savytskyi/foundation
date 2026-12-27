import 'package:flutter/material.dart';
import 'package:flutter_app/utils/desktop_ui.dart' show setWindowEffect;
import 'package:flutter_app/widgets/common/app_sidebar.dart' show AppSidebar;
import 'package:flutter_app/utils/app_logger.dart' show AppLogger;
import 'package:flutter_app/widgets/auth/email_verification_banner_widget.dart';

class MainLayout extends StatefulWidget {
  final Widget child;
  final Future<void> Function()? applyWindowEffects;

  const MainLayout({super.key, required this.child, this.applyWindowEffects});

  static void openDrawer(BuildContext context) {
    final shell = context.findAncestorStateOfType<_MainLayoutState>();
    (shell?._scaffoldKey.currentState ?? Scaffold.maybeOf(context))
        ?.openDrawer();
  }

  @override
  State<MainLayout> createState() => _MainLayoutState();
}

class _MainLayoutState extends State<MainLayout> {
  bool _isCollapsed = false;
  final GlobalKey<ScaffoldState> _scaffoldKey = GlobalKey<ScaffoldState>();

  @override
  void initState() {
    super.initState();

    // Apply window effects when MainLayout is first created
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _applyWindowEffects();
    });
  }

  Future<void> _applyWindowEffects() async {
    try {
      await (widget.applyWindowEffects ?? setWindowEffect)();
      AppLogger.logSuccess('🖼️ Window effects applied successfully');
    } catch (e) {
      AppLogger.logError('MainLayout._applyWindowEffects', e);
    }
  }

  Widget _buildShellContent() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const EmailVerificationBanner(),
        Expanded(child: widget.child),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final screenWidth = MediaQuery.of(context).size.width;
    final isDesktop = screenWidth >= 1200;
    final isTablet = screenWidth >= 768 && screenWidth < 1200;

    if (isDesktop || isTablet) {
      // Desktop/Tablet: Permanent sidebar with collapse functionality
      return Scaffold(
        backgroundColor: Colors.transparent,
        body: Row(
          children: [
            AppSidebar(
              isLargeScreen: true,
              isCollapsed: _isCollapsed,
              onToggle: () => setState(() => _isCollapsed = !_isCollapsed),
            ),
            Expanded(
              child: Container(
                margin: const EdgeInsets.fromLTRB(10, 10, 10, 10),
                clipBehavior: Clip.hardEdge,
                decoration: BoxDecoration(
                  color: Theme.of(context).colorScheme.surface,
                  borderRadius: BorderRadius.circular(10),
                  boxShadow: [
                    BoxShadow(
                      color: Theme.of(
                        context,
                      ).colorScheme.shadow.withAlpha(150),
                      blurRadius: 2,
                      offset: const Offset(0, 1),
                    ),
                  ],
                ),
                child: _buildShellContent(),
              ),
            ),
          ],
        ),
      );
    } else {
      // Mobile: Drawer with global key
      return Scaffold(
        key: _scaffoldKey,
        drawer: const AppSidebar(isLargeScreen: false),
        body: _buildShellContent(),
      );
    }
  }
}
