import 'package:flutter/widgets.dart';
import 'package:go_router/go_router.dart';

/// Leaves the current page. A page that was opened by a link has nothing below
/// it, where a plain pop would fail; from there the way back is home.
void goBack(BuildContext context) {
  final navigator = Navigator.of(context);
  if (navigator.canPop()) {
    navigator.pop();
  } else {
    GoRouter.maybeOf(context)?.go('/home');
  }
}
