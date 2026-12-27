import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/utils/error_handler.dart';

void main() {
  Future<BuildContext> pumpScaffold(
    WidgetTester tester,
    ThemeData theme,
  ) async {
    late BuildContext context;
    await tester.pumpWidget(
      MaterialApp(
        theme: theme,
        home: Builder(
          builder: (ctx) {
            context = ctx;
            return const Scaffold(body: SizedBox());
          },
        ),
      ),
    );
    return context;
  }

  testWidgets('showError displays a snackbar with error color', (tester) async {
    final theme = ThemeData(
      colorScheme: ColorScheme.fromSeed(seedColor: Colors.blue),
    );
    final context = await pumpScaffold(tester, theme);

    ErrorHandler.showError(context, 'Oops');
    await tester.pump();

    expect(find.text('Oops'), findsOneWidget);
    final snackBar = tester.widget<SnackBar>(find.byType(SnackBar));
    expect(snackBar.backgroundColor, theme.colorScheme.error);
  });

  testWidgets('showSuccess displays a snackbar with success color', (
    tester,
  ) async {
    final theme = ThemeData(
      colorScheme: ColorScheme.fromSeed(seedColor: Colors.blue),
    );
    final context = await pumpScaffold(tester, theme);

    ErrorHandler.showSuccess(context, 'All good');
    await tester.pump();

    expect(find.text('All good'), findsOneWidget);
    final snackBar = tester.widget<SnackBar>(find.byType(SnackBar));
    expect(snackBar.backgroundColor, Colors.green);
  });

  testWidgets('showInfo displays a snackbar with primary container color', (
    tester,
  ) async {
    final theme = ThemeData(
      colorScheme: ColorScheme.fromSeed(seedColor: Colors.blue),
    );
    final context = await pumpScaffold(tester, theme);

    ErrorHandler.showInfo(context, 'FYI');
    await tester.pump();

    expect(find.text('FYI'), findsOneWidget);
    final snackBar = tester.widget<SnackBar>(find.byType(SnackBar));
    expect(snackBar.backgroundColor, theme.colorScheme.primaryContainer);
  });
}
