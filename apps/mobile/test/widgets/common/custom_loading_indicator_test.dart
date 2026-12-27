import 'package:flutter/material.dart';
import 'package:flutter_app/widgets/common/custom_loading_indicator.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('CustomLoadingIndicator shows message and custom color', (
    tester,
  ) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: CustomLoadingIndicator(
          message: 'Loading profile',
          color: Colors.red,
        ),
      ),
    );

    final indicator = tester.widget<CircularProgressIndicator>(
      find.byType(CircularProgressIndicator),
    );
    final valueColor = indicator.valueColor as AlwaysStoppedAnimation<Color>;

    expect(find.text('Loading profile'), findsOneWidget);
    expect(valueColor.value, Colors.red);
  });

  testWidgets(
    'CustomLoadingIndicator renders overlay scrim around loading UI',
    (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Stack(
            children: [
              Text('Underlying content'),
              CustomLoadingIndicator(message: 'Saving', overlay: true),
            ],
          ),
        ),
      );

      final hasScrim = tester
          .widgetList<Container>(find.byType(Container))
          .any(
            (container) =>
                container.color == Colors.black.withValues(alpha: 0.5),
          );

      expect(find.text('Underlying content'), findsOneWidget);
      expect(find.text('Saving'), findsOneWidget);
      expect(find.byType(CircularProgressIndicator), findsOneWidget);
      expect(hasScrim, isTrue);
    },
  );
}
