import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:flutter_app/screens/settings/faq_screen.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/mockito.dart';

import '../../blocs/auth/auth_bloc_test.mocks.dart' show MockApiClient;

Map<String, dynamic> _faqJson({
  required String id,
  required String question,
  required String answer,
  String? category,
}) {
  return {
    'id': id,
    'question': question,
    'answer': answer,
    'category': category,
    'sortOrder': 0,
    'isActive': true,
    'createdAt': DateTime.utc(2024, 1, 1).toIso8601String(),
    'updatedAt': DateTime.utc(2024, 1, 1).toIso8601String(),
  };
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  tearDown(BlocProviders.resetForTests);

  Future<void> pumpSubject(WidgetTester tester, MockApiClient apiClient) async {
    when(apiClient.baseUrl).thenReturn('http://test');
    when(apiClient.close()).thenAnswer((_) async {});
    BlocProviders.setApiClientForTests(apiClient);

    await tester.pumpWidget(const MaterialApp(home: FAQScreen()));
    await tester.pump();
  }

  testWidgets('loads and filters FAQs from the API client', (tester) async {
    final apiClient = MockApiClient();
    when(apiClient.get('/api/settings/faqs')).thenAnswer(
      (_) async => [
        _faqJson(
          id: 'faq-1',
          question: 'How do refunds work?',
          answer: 'Refunds are reviewed by support.',
          category: 'Billing',
        ),
        _faqJson(
          id: 'faq-2',
          question: 'How do I update my account?',
          answer: 'Open profile settings to update account details.',
          category: 'Account',
        ),
      ],
    );

    await pumpSubject(tester, apiClient);

    expect(find.text('FAQs'), findsOneWidget);
    expect(find.text('How do refunds work?'), findsOneWidget);
    expect(find.text('How do I update my account?'), findsOneWidget);

    await tester.enterText(find.byType(TextField), 'refund');
    await tester.pump();

    expect(find.text('How do refunds work?'), findsOneWidget);
    expect(find.text('How do I update my account?'), findsNothing);

    await tester.tap(find.text('Billing'));
    await tester.pump();

    expect(find.text('How do refunds work?'), findsOneWidget);
  });

  testWidgets('shows empty state for empty API response', (tester) async {
    final apiClient = MockApiClient();
    when(apiClient.get('/api/settings/faqs')).thenAnswer((_) async => []);

    await pumpSubject(tester, apiClient);

    expect(find.text('No FAQs available'), findsOneWidget);
  });

  testWidgets('shows error state and retries loading FAQs', (tester) async {
    final apiClient = MockApiClient();
    var calls = 0;
    when(apiClient.get('/api/settings/faqs')).thenAnswer((_) async {
      calls += 1;
      if (calls == 1) {
        throw Exception('network down');
      }
      return [
        _faqJson(
          id: 'faq-1',
          question: 'Can I contact support?',
          answer: 'Yes, support is available from settings.',
          category: 'Support',
        ),
      ];
    });

    await pumpSubject(tester, apiClient);

    expect(find.text('Failed to load FAQs'), findsOneWidget);

    await tester.tap(find.text('Retry'));
    await tester.pump();
    await tester.pump();

    expect(find.text('Can I contact support?'), findsOneWidget);
  });
}
