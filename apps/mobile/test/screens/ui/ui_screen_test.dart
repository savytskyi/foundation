import 'package:flutter/material.dart';
import 'package:flutter_app/screens/ui/ui_screen.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Widget buildSubject() {
    return const MaterialApp(home: UIScreen());
  }

  Future<void> setSurfaceSize(WidgetTester tester, Size size) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = size;
    addTearDown(() async {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });
  }

  testWidgets('renders the UI catalog sections', (tester) async {
    await tester.pumpWidget(buildSubject());

    expect(find.text('UI Elements'), findsOneWidget);
    expect(find.text('Typography'), findsOneWidget);
    expect(find.text('Display Large'), findsOneWidget);
    expect(find.text('Colors'), findsOneWidget);
    expect(find.text('Primary'), findsOneWidget);
    expect(find.text('Buttons'), findsOneWidget);
    expect(find.text('Input Fields'), findsOneWidget);
    expect(find.text('Selection Controls'), findsOneWidget);
    expect(find.text('Dropdown'), findsOneWidget);
    expect(find.text('Cards'), findsOneWidget);
    expect(find.text('Dialogs & Sheets'), findsOneWidget);
    expect(find.text('Progress Indicators'), findsOneWidget);
    expect(find.text('Icons'), findsOneWidget);
    expect(find.text('List Items'), findsOneWidget);

    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('updates selection controls and dropdown state', (tester) async {
    await tester.pumpWidget(buildSubject());

    tester
        .widget<SwitchListTile>(find.widgetWithText(SwitchListTile, 'Switch'))
        .onChanged!(true);
    await tester.pump();
    expect(
      tester
          .widget<SwitchListTile>(find.widgetWithText(SwitchListTile, 'Switch'))
          .value,
      isTrue,
    );

    tester
        .widget<CheckboxListTile>(
          find.widgetWithText(CheckboxListTile, 'Checkbox'),
        )
        .onChanged!(true);
    await tester.pump();
    expect(
      tester
          .widget<CheckboxListTile>(
            find.widgetWithText(CheckboxListTile, 'Checkbox'),
          )
          .value,
      isTrue,
    );

    tester.widget<RadioGroup<int>>(find.byType(RadioGroup<int>)).onChanged(2);
    await tester.pump();
    expect(
      tester.widget<RadioGroup<int>>(find.byType(RadioGroup<int>)).groupValue,
      2,
    );

    tester.widget<Slider>(find.byType(Slider)).onChanged!(80);
    await tester.pump();
    expect(find.text('Slider: 80'), findsOneWidget);

    tester
        .widget<DropdownButtonFormField<String>>(
          find.byType(DropdownButtonFormField<String>),
        )
        .onChanged!('Option 2');
    await tester.pump();
    expect(find.text('Option 2'), findsOneWidget);

    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('shows snackbars from catalog buttons and list items', (
    tester,
  ) async {
    await tester.pumpWidget(buildSubject());

    tester
        .widget<IconButton>(find.widgetWithIcon(IconButton, Icons.palette))
        .onPressed!();
    await tester.pump();
    expect(find.text('Theme palette icon pressed'), findsOneWidget);

    tester
        .widget<ElevatedButton>(find.widgetWithText(ElevatedButton, 'Elevated'))
        .onPressed!();
    await tester.pump();

    tester
        .widget<FilledButton>(find.widgetWithText(FilledButton, 'Filled'))
        .onPressed!();
    await tester.pump();

    tester
        .widget<OutlinedButton>(find.widgetWithText(OutlinedButton, 'Outlined'))
        .onPressed!();
    await tester.pump();

    tester
        .widget<TextButton>(find.widgetWithText(TextButton, 'Text'))
        .onPressed!();
    await tester.pump();

    tester
        .widget<IconButton>(find.widgetWithIcon(IconButton, Icons.favorite))
        .onPressed!();
    await tester.pump();

    tester
        .widget<FloatingActionButton>(find.byType(FloatingActionButton))
        .onPressed!();
    await tester.pump();

    tester
        .widget<ListTile>(find.widgetWithText(ListTile, 'Standard Card'))
        .onTap!();
    await tester.pump();

    tester
        .widget<TextButton>(find.widgetWithText(TextButton, 'ACTION'))
        .onPressed!();
    await tester.pump();

    tester
        .widget<ListTile>(
          find.widgetWithText(ListTile, 'List Item with Avatar'),
        )
        .onTap!();
    await tester.pump();

    tester.widget<ListTile>(find.widgetWithText(ListTile, 'Email')).onTap!();
    await tester.pump();

    tester.widget<ListTile>(find.widgetWithText(ListTile, 'Phone')).onTap!();
    await tester.pump();
    expect(tester.takeException(), isNull);

    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('opens and dismisses dialog bottom sheet and error snackbar', (
    tester,
  ) async {
    await tester.pumpWidget(buildSubject());

    tester
        .widget<ElevatedButton>(
          find.widgetWithText(ElevatedButton, 'Show Dialog'),
        )
        .onPressed!();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Sample Dialog'), findsOneWidget);

    await tester.tap(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.widgetWithText(ElevatedButton, 'OK'),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Sample Dialog'), findsNothing);

    tester
        .widget<ElevatedButton>(
          find.widgetWithText(ElevatedButton, 'Show Bottom Sheet'),
        )
        .onPressed!();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Bottom Sheet'), findsOneWidget);

    await tester.tap(
      find.descendant(
        of: find.byType(BottomSheet),
        matching: find.widgetWithText(TextButton, 'Cancel'),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Bottom Sheet'), findsNothing);

    tester
        .widget<ElevatedButton>(
          find.widgetWithText(ElevatedButton, 'Show SnackBar'),
        )
        .onPressed!();
    await tester.pump();
    expect(find.text('Success message'), findsOneWidget);

    tester
        .widget<ElevatedButton>(
          find.widgetWithText(ElevatedButton, 'Show Error'),
        )
        .onPressed!();
    await tester.pump();
    expect(tester.takeException(), isNull);

    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('dismisses alternate dialog sheet and snackbar actions', (
    tester,
  ) async {
    await tester.pumpWidget(buildSubject());

    tester
        .widget<ElevatedButton>(
          find.widgetWithText(ElevatedButton, 'Show Dialog'),
        )
        .onPressed!();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Sample Dialog'), findsOneWidget);

    await tester.tap(
      find.descendant(
        of: find.byType(AlertDialog),
        matching: find.widgetWithText(TextButton, 'Cancel'),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Sample Dialog'), findsNothing);

    tester
        .widget<ElevatedButton>(
          find.widgetWithText(ElevatedButton, 'Show Bottom Sheet'),
        )
        .onPressed!();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Bottom Sheet'), findsOneWidget);

    await tester.tap(
      find.descendant(
        of: find.byType(BottomSheet),
        matching: find.widgetWithText(ElevatedButton, 'OK'),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(find.text('Bottom Sheet'), findsNothing);

    tester
        .widget<ElevatedButton>(
          find.widgetWithText(ElevatedButton, 'Show SnackBar'),
        )
        .onPressed!();
    await tester.pump();
    expect(find.text('Success message'), findsOneWidget);

    tester
        .widget<SnackBarAction>(find.widgetWithText(SnackBarAction, 'Dismiss'))
        .onPressed();
    await tester.pump();

    expect(find.text('Success message'), findsNothing);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('mobile app bar exposes menu action without throwing', (
    tester,
  ) async {
    await setSurfaceSize(tester, const Size(600, 800));
    await tester.pumpWidget(buildSubject());

    final menuButton = find.descendant(
      of: find.byType(AppBar),
      matching: find.widgetWithIcon(IconButton, Icons.menu),
    );
    expect(menuButton, findsOneWidget);

    tester.widget<IconButton>(menuButton).onPressed!();
    await tester.pump();

    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox.shrink());
  });
}
