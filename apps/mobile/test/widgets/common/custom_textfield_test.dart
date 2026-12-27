import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/widgets/common/custom_textfield.dart';

Widget _wrap(Widget child) {
  return MaterialApp(
    home: Scaffold(
      body: Padding(padding: const EdgeInsets.all(16), child: child),
    ),
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('CustomTextField toggles password visibility', (tester) async {
    await tester.pumpWidget(
      _wrap(
        const CustomTextField(
          label: 'Password',
          initialValue: 'secret',
          obscureText: true,
          showTogglePasswordVisibility: true,
        ),
      ),
    );

    EditableText editableText() {
      return tester.widget<EditableText>(find.byType(EditableText));
    }

    expect(editableText().obscureText, isTrue);
    expect(find.byIcon(Icons.visibility), findsOneWidget);

    await tester.tap(find.byIcon(Icons.visibility));
    await tester.pump();

    expect(editableText().obscureText, isFalse);
    expect(find.byIcon(Icons.visibility_off), findsOneWidget);

    await tester.tap(find.byIcon(Icons.visibility_off));
    await tester.pump();

    expect(editableText().obscureText, isTrue);
    expect(find.byIcon(Icons.visibility), findsOneWidget);
  });

  testWidgets('CustomTextField manages initial values without a controller', (
    tester,
  ) async {
    await tester.pumpWidget(
      _wrap(
        const CustomTextField(
          label: 'Name',
          initialValue: 'Ada',
          prefixIcon: Icons.person,
          maxLength: 40,
        ),
      ),
    );

    expect(find.text('Name'), findsOneWidget);
    expect(find.text('Ada'), findsOneWidget);
    expect(find.byIcon(Icons.person), findsOneWidget);

    await tester.pumpWidget(_wrap(const SizedBox.shrink()));
    await tester.pump();
  });

  test('CustomTextField rejects controller and initialValue together', () {
    final controller = TextEditingController(text: 'Ada');
    addTearDown(controller.dispose);

    expect(
      () => CustomTextField(
        label: 'Name',
        controller: controller,
        initialValue: 'Grace',
      ),
      throwsAssertionError,
    );
  });
}
