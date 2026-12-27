import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/faq_model.dart';
import 'package:flutter_app/widgets/faq/faq_item_widget.dart';
import 'package:flutter_app/widgets/faq/state_widgets/faq_empty_widget.dart';
import 'package:flutter_app/widgets/faq/state_widgets/faq_error_widget.dart';
import 'package:flutter_app/widgets/faq/state_widgets/faq_loaded_widget.dart';
import 'package:flutter_app/widgets/faq/state_widgets/faq_loading_widget.dart';

FAQ _faq({
  required String id,
  required String question,
  required String answer,
  String? category,
}) {
  final now = DateTime.utc(2024, 1, 1);
  return FAQ(
    id: id,
    question: question,
    answer: answer,
    category: category,
    sortOrder: 0,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  );
}

Widget _wrap(Widget child) {
  return MaterialApp(home: Scaffold(body: child));
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('FAQItemWidget expands and collapses answer with category', (
    tester,
  ) async {
    final faq = _faq(
      id: 'faq-1',
      question: 'How do refunds work?',
      answer: 'Refunds are reviewed by support.',
      category: 'Billing',
    );

    await tester.pumpWidget(_wrap(FAQItemWidget(faq: faq)));

    expect(find.text('How do refunds work?'), findsOneWidget);
    expect(find.text('Refunds are reviewed by support.'), findsNothing);
    expect(find.byIcon(Icons.expand_more), findsOneWidget);

    await tester.tap(find.text('How do refunds work?'));
    await tester.pumpAndSettle();

    expect(find.text('Refunds are reviewed by support.'), findsOneWidget);
    expect(find.text('Billing'), findsOneWidget);
    expect(find.byIcon(Icons.expand_less), findsOneWidget);

    await tester.tap(find.text('How do refunds work?'));
    await tester.pumpAndSettle();

    expect(find.text('Refunds are reviewed by support.'), findsNothing);
    expect(find.byIcon(Icons.expand_more), findsOneWidget);
  });

  testWidgets('FAQLoadedWidget searches, filters, and renders FAQs', (
    tester,
  ) async {
    String? searchQuery;
    String? selectedCategory;

    await tester.pumpWidget(
      _wrap(
        FAQLoadedWidget(
          faqs: [
            _faq(
              id: 'faq-1',
              question: 'How do refunds work?',
              answer: 'Refunds are reviewed by support.',
              category: 'Billing',
            ),
          ],
          categories: const ['All', 'Billing', 'Account'],
          searchQuery: '',
          selectedCategory: null,
          onSearchChanged: (value) {
            searchQuery = value;
          },
          onCategoryChanged: (value) {
            selectedCategory = value;
          },
        ),
      ),
    );

    expect(find.text('How do refunds work?'), findsOneWidget);

    await tester.enterText(find.byType(TextField), 'refund');
    await tester.pump();
    expect(searchQuery, 'refund');

    await tester.tap(find.text('Billing'));
    await tester.pump();
    expect(selectedCategory, 'Billing');
  });

  testWidgets('FAQEmptyWidget distinguishes empty and filtered states', (
    tester,
  ) async {
    await tester.pumpWidget(_wrap(const FAQEmptyWidget(searchQuery: '')));
    expect(find.text('No FAQs available'), findsOneWidget);

    await tester.pumpWidget(_wrap(const FAQEmptyWidget(searchQuery: 'refund')));
    expect(find.text('No FAQs found matching your search'), findsOneWidget);
  });

  testWidgets('FAQErrorWidget shows retry action when provided', (
    tester,
  ) async {
    var retried = false;

    await tester.pumpWidget(
      _wrap(
        FAQErrorWidget(
          message: 'Unable to load FAQs',
          onRetry: () {
            retried = true;
          },
        ),
      ),
    );

    expect(find.text('Unable to load FAQs'), findsOneWidget);

    await tester.tap(find.text('Retry'));
    await tester.pump();

    expect(retried, isTrue);

    await tester.pumpWidget(
      _wrap(const FAQErrorWidget(message: 'Still unavailable')),
    );

    expect(find.text('Retry'), findsNothing);
  });

  testWidgets('FAQLoadingWidget renders a centered progress indicator', (
    tester,
  ) async {
    await tester.pumpWidget(_wrap(const FAQLoadingWidget()));

    expect(find.byType(Center), findsOneWidget);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);
  });
}
