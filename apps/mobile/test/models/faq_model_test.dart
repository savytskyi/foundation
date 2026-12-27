import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/faq_model.dart';

void main() {
  group('FAQ Model', () {
    final testCreatedAt = DateTime(2023, 1, 1, 10, 0, 0);
    final testUpdatedAt = DateTime(2023, 1, 2, 15, 30, 0);

    group('constructor', () {
      test('creates FAQ with required fields', () {
        final faq = FAQ(
          id: '1',
          question: 'What is Flutter?',
          answer: 'Flutter is a UI toolkit by Google.',
          sortOrder: 1,
          isActive: true,
          createdAt: testCreatedAt,
          updatedAt: testUpdatedAt,
        );

        expect(faq.id, '1');
        expect(faq.question, 'What is Flutter?');
        expect(faq.answer, 'Flutter is a UI toolkit by Google.');
        expect(faq.category, null);
        expect(faq.sortOrder, 1);
        expect(faq.isActive, true);
        expect(faq.createdAt, testCreatedAt);
        expect(faq.updatedAt, testUpdatedAt);
      });

      test('creates FAQ with all fields', () {
        final faq = FAQ(
          id: '1',
          question: 'What is Flutter?',
          answer: 'Flutter is a UI toolkit by Google.',
          category: 'General',
          sortOrder: 1,
          isActive: true,
          createdAt: testCreatedAt,
          updatedAt: testUpdatedAt,
        );

        expect(faq.id, '1');
        expect(faq.question, 'What is Flutter?');
        expect(faq.answer, 'Flutter is a UI toolkit by Google.');
        expect(faq.category, 'General');
        expect(faq.sortOrder, 1);
        expect(faq.isActive, true);
        expect(faq.createdAt, testCreatedAt);
        expect(faq.updatedAt, testUpdatedAt);
      });
    });

    group('fromJson', () {
      test('creates FAQ from JSON with all fields', () {
        final json = {
          'id': '1',
          'question': 'What is Flutter?',
          'answer': 'Flutter is a UI toolkit by Google.',
          'category': 'General',
          'sortOrder': 1,
          'isActive': true,
          'createdAt': testCreatedAt.toIso8601String(),
          'updatedAt': testUpdatedAt.toIso8601String(),
        };

        final faq = FAQ.fromJson(json);

        expect(faq.id, '1');
        expect(faq.question, 'What is Flutter?');
        expect(faq.answer, 'Flutter is a UI toolkit by Google.');
        expect(faq.category, 'General');
        expect(faq.sortOrder, 1);
        expect(faq.isActive, true);
        expect(faq.createdAt, testCreatedAt);
        expect(faq.updatedAt, testUpdatedAt);
      });

      test('creates FAQ from JSON with minimal fields', () {
        final json = {
          'id': '1',
          'question': 'What is Flutter?',
          'answer': 'Flutter is a UI toolkit by Google.',
          'createdAt': testCreatedAt.toIso8601String(),
          'updatedAt': testUpdatedAt.toIso8601String(),
        };

        final faq = FAQ.fromJson(json);

        expect(faq.id, '1');
        expect(faq.question, 'What is Flutter?');
        expect(faq.answer, 'Flutter is a UI toolkit by Google.');
        expect(faq.category, null);
        expect(faq.sortOrder, 0); // Default value
        expect(faq.isActive, true); // Default value
        expect(faq.createdAt, testCreatedAt);
        expect(faq.updatedAt, testUpdatedAt);
      });

      test('handles null category', () {
        final json = {
          'id': '1',
          'question': 'What is Flutter?',
          'answer': 'Flutter is a UI toolkit by Google.',
          'category': null,
          'sortOrder': 1,
          'isActive': true,
          'createdAt': testCreatedAt.toIso8601String(),
          'updatedAt': testUpdatedAt.toIso8601String(),
        };

        final faq = FAQ.fromJson(json);

        expect(faq.category, null);
      });

      test('handles missing sortOrder with default value', () {
        final json = {
          'id': '1',
          'question': 'What is Flutter?',
          'answer': 'Flutter is a UI toolkit by Google.',
          'createdAt': testCreatedAt.toIso8601String(),
          'updatedAt': testUpdatedAt.toIso8601String(),
        };

        final faq = FAQ.fromJson(json);

        expect(faq.sortOrder, 0);
      });

      test('handles missing isActive with default value', () {
        final json = {
          'id': '1',
          'question': 'What is Flutter?',
          'answer': 'Flutter is a UI toolkit by Google.',
          'createdAt': testCreatedAt.toIso8601String(),
          'updatedAt': testUpdatedAt.toIso8601String(),
        };

        final faq = FAQ.fromJson(json);

        expect(faq.isActive, true);
      });

      test('parses date strings correctly', () {
        final json = {
          'id': '1',
          'question': 'What is Flutter?',
          'answer': 'Flutter is a UI toolkit by Google.',
          'createdAt': '2023-06-15T14:30:00.000Z',
          'updatedAt': '2023-12-25T23:59:59.999Z',
        };

        final faq = FAQ.fromJson(json);

        expect(faq.createdAt, DateTime.parse('2023-06-15T14:30:00.000Z'));
        expect(faq.updatedAt, DateTime.parse('2023-12-25T23:59:59.999Z'));
      });
    });

    group('toJson', () {
      test('converts FAQ to JSON with all fields', () {
        final faq = FAQ(
          id: '1',
          question: 'What is Flutter?',
          answer: 'Flutter is a UI toolkit by Google.',
          category: 'General',
          sortOrder: 1,
          isActive: true,
          createdAt: testCreatedAt,
          updatedAt: testUpdatedAt,
        );

        final json = faq.toJson();

        expect(json, {
          'id': '1',
          'question': 'What is Flutter?',
          'answer': 'Flutter is a UI toolkit by Google.',
          'category': 'General',
          'sortOrder': 1,
          'isActive': true,
          'createdAt': testCreatedAt.toIso8601String(),
          'updatedAt': testUpdatedAt.toIso8601String(),
        });
      });

      test('converts FAQ to JSON with null category', () {
        final faq = FAQ(
          id: '1',
          question: 'What is Flutter?',
          answer: 'Flutter is a UI toolkit by Google.',
          category: null,
          sortOrder: 1,
          isActive: true,
          createdAt: testCreatedAt,
          updatedAt: testUpdatedAt,
        );

        final json = faq.toJson();

        expect(json['category'], null);
      });

      test('formats dates correctly', () {
        final faq = FAQ(
          id: '1',
          question: 'What is Flutter?',
          answer: 'Flutter is a UI toolkit by Google.',
          sortOrder: 1,
          isActive: true,
          createdAt: testCreatedAt,
          updatedAt: testUpdatedAt,
        );

        final json = faq.toJson();

        expect(json['createdAt'], testCreatedAt.toIso8601String());
        expect(json['updatedAt'], testUpdatedAt.toIso8601String());
      });

      test('handles boolean values correctly', () {
        final activeFaq = FAQ(
          id: '1',
          question: 'Active FAQ',
          answer: 'This is active',
          sortOrder: 1,
          isActive: true,
          createdAt: testCreatedAt,
          updatedAt: testUpdatedAt,
        );

        final inactiveFaq = FAQ(
          id: '2',
          question: 'Inactive FAQ',
          answer: 'This is inactive',
          sortOrder: 2,
          isActive: false,
          createdAt: testCreatedAt,
          updatedAt: testUpdatedAt,
        );

        expect(activeFaq.toJson()['isActive'], true);
        expect(inactiveFaq.toJson()['isActive'], false);
      });
    });

    group('serialization round trip', () {
      test('maintains data integrity through JSON conversion', () {
        final originalFaq = FAQ(
          id: '1',
          question: 'What is Flutter?',
          answer: 'Flutter is a UI toolkit by Google.',
          category: 'General',
          sortOrder: 5,
          isActive: false,
          createdAt: testCreatedAt,
          updatedAt: testUpdatedAt,
        );

        final json = originalFaq.toJson();
        final deserializedFaq = FAQ.fromJson(json);

        expect(deserializedFaq.id, originalFaq.id);
        expect(deserializedFaq.question, originalFaq.question);
        expect(deserializedFaq.answer, originalFaq.answer);
        expect(deserializedFaq.category, originalFaq.category);
        expect(deserializedFaq.sortOrder, originalFaq.sortOrder);
        expect(deserializedFaq.isActive, originalFaq.isActive);
        expect(deserializedFaq.createdAt, originalFaq.createdAt);
        expect(deserializedFaq.updatedAt, originalFaq.updatedAt);
      });

      test('maintains data integrity with null category', () {
        final originalFaq = FAQ(
          id: '1',
          question: 'What is Flutter?',
          answer: 'Flutter is a UI toolkit by Google.',
          category: null,
          sortOrder: 1,
          isActive: true,
          createdAt: testCreatedAt,
          updatedAt: testUpdatedAt,
        );

        final json = originalFaq.toJson();
        final deserializedFaq = FAQ.fromJson(json);

        expect(deserializedFaq.category, null);
        expect(deserializedFaq.id, originalFaq.id);
        expect(deserializedFaq.question, originalFaq.question);
        expect(deserializedFaq.answer, originalFaq.answer);
        expect(deserializedFaq.sortOrder, originalFaq.sortOrder);
        expect(deserializedFaq.isActive, originalFaq.isActive);
        expect(deserializedFaq.createdAt, originalFaq.createdAt);
        expect(deserializedFaq.updatedAt, originalFaq.updatedAt);
      });
    });
  });
}
