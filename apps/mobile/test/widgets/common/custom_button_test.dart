import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/widgets/common/custom_button.dart';

Widget _wrap(Widget child) {
  return MaterialApp(home: Scaffold(body: child));
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('CustomButton builds each button type and handles taps', (
    tester,
  ) async {
    final tapped = <String>[];

    await tester.pumpWidget(
      _wrap(
        Column(
          children: [
            CustomButton(
              text: 'Primary',
              isFullWidth: false,
              icon: Icons.save,
              onPressed: () => tapped.add('primary'),
            ),
            CustomButton(
              text: 'Secondary',
              type: ButtonType.secondary,
              isFullWidth: false,
              onPressed: () => tapped.add('secondary'),
            ),
            CustomButton(
              text: 'Outlined',
              type: ButtonType.outlined,
              isFullWidth: false,
              onPressed: () => tapped.add('outlined'),
            ),
            CustomButton(
              text: 'Text',
              type: ButtonType.text,
              isFullWidth: false,
              onPressed: () => tapped.add('text'),
            ),
          ],
        ),
      ),
    );

    expect(find.byType(ElevatedButton), findsNWidgets(2));
    expect(find.byType(OutlinedButton), findsOneWidget);
    expect(find.byType(TextButton), findsOneWidget);
    expect(find.byIcon(Icons.save), findsOneWidget);

    await tester.tap(find.text('Primary'));
    await tester.tap(find.text('Secondary'));
    await tester.tap(find.text('Outlined'));
    await tester.tap(find.text('Text'));
    await tester.pump();

    expect(tapped, ['primary', 'secondary', 'outlined', 'text']);
  });

  testWidgets('CustomButton disables actions while loading', (tester) async {
    var tapped = false;

    await tester.pumpWidget(
      _wrap(
        CustomButton(
          text: 'Submit',
          isLoading: true,
          onPressed: () {
            tapped = true;
          },
        ),
      ),
    );

    expect(find.byType(SizedBox), findsWidgets);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
    expect(find.text('Submit'), findsNothing);

    await tester.tap(find.byType(ElevatedButton));
    await tester.pump();

    expect(tapped, isFalse);
  });
}
