import 'package:flutter_app/repositories/settings_repository.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:bloc_test/bloc_test.dart';
import 'package:mockito/mockito.dart';
import 'package:mockito/annotations.dart';
import 'package:flutter_app/blocs/faq/faq_bloc.dart';
import 'package:flutter_app/blocs/faq/faq_event.dart';
import 'package:flutter_app/blocs/faq/faq_state.dart';
import 'package:flutter_app/models/faq_model.dart';
import 'package:flutter_app/services/api_client.dart';

import 'faq_bloc_test.mocks.dart';

final DateTime _defaultCreatedAt = DateTime(2024, 1, 1);
final DateTime _defaultUpdatedAt = DateTime(2024, 1, 2);

FAQ _buildFaq({
  required String id,
  required String question,
  required String answer,
  String? category,
  required int sortOrder,
}) {
  return FAQ(
    id: id,
    question: question,
    answer: answer,
    category: category,
    sortOrder: sortOrder,
    isActive: true,
    createdAt: _defaultCreatedAt,
    updatedAt: _defaultUpdatedAt,
  );
}

@GenerateMocks([ApiClient])
void main() {
  group('FAQBloc', () {
    late MockApiClient mockApiClient;

    setUp(() {
      mockApiClient = MockApiClient();
    });

    test('initial state is FAQInitial', () {
      final faqBloc = FAQBloc(
        settingsRepository: SettingsRepository(apiClient: mockApiClient),
      );
      expect(faqBloc.state, isA<FAQInitial>());
      faqBloc.close();
    });

    group('LoadFAQsEvent', () {
      final createdAtIso = _defaultCreatedAt.toIso8601String();
      final updatedAtIso = _defaultUpdatedAt.toIso8601String();
      final mockFaqsResponse = {
        'faqs': [
          {
            'id': '1',
            'question': 'What is this app?',
            'answer': 'This is a test app',
            'category': 'General',
            'sortOrder': 1,
            'isActive': true,
            'createdAt': createdAtIso,
            'updatedAt': updatedAtIso,
          },
          {
            'id': '2',
            'question': 'How to use?',
            'answer': 'Just follow the instructions',
            'category': 'Usage',
            'sortOrder': 2,
            'isActive': true,
            'createdAt': createdAtIso,
            'updatedAt': updatedAtIso,
          },
        ],
      };

      final expectedFaqIds = ['1', '2'];

      blocTest<FAQBloc, FAQState>(
        'emits [FAQLoading, FAQLoaded] when LoadFAQsEvent is successful',
        build: () {
          when(
            mockApiClient.get(any),
          ).thenAnswer((_) async => mockFaqsResponse);
          return FAQBloc(
            settingsRepository: SettingsRepository(apiClient: mockApiClient),
          );
        },
        act: (bloc) => bloc.add(LoadFAQsEvent()),
        expect: () => [
          FAQLoading(),
          isA<FAQLoaded>()
              .having(
                (state) => state.allFaqs.map((faq) => faq.id).toList(),
                'allFaqs ids',
                expectedFaqIds,
              )
              .having(
                (state) => state.filteredFaqs.map((faq) => faq.id).toList(),
                'filteredFaqs ids',
                expectedFaqIds,
              ),
        ],
      );

      blocTest<FAQBloc, FAQState>(
        'emits [FAQLoading, FAQError] when LoadFAQsEvent fails',
        build: () {
          when(mockApiClient.get(any)).thenThrow(Exception('Network error'));
          return FAQBloc(
            settingsRepository: SettingsRepository(apiClient: mockApiClient),
          );
        },
        act: (bloc) => bloc.add(LoadFAQsEvent()),
        expect: () => [FAQLoading(), const FAQError('Failed to load FAQs')],
      );

      blocTest<FAQBloc, FAQState>(
        'emits [FAQLoading, FAQLoaded] with empty list when API returns no FAQs',
        build: () {
          when(mockApiClient.get(any)).thenAnswer((_) async => {'faqs': []});
          return FAQBloc(
            settingsRepository: SettingsRepository(apiClient: mockApiClient),
          );
        },
        act: (bloc) => bloc.add(LoadFAQsEvent()),
        expect: () => [
          FAQLoading(),
          const FAQLoaded(allFaqs: [], filteredFaqs: []),
        ],
      );

      blocTest<FAQBloc, FAQState>(
        'emits [FAQLoading, FAQError] when the answer is empty',
        build: () {
          when(mockApiClient.get(any)).thenAnswer((_) async => null);
          return FAQBloc(
            settingsRepository: SettingsRepository(apiClient: mockApiClient),
          );
        },
        act: (bloc) => bloc.add(LoadFAQsEvent()),
        expect: () => [FAQLoading(), isA<FAQError>()],
      );

      blocTest<FAQBloc, FAQState>(
        'emits [FAQLoading, FAQError] when the answer has no FAQs',
        build: () {
          when(mockApiClient.get(any)).thenAnswer((_) async => {});
          return FAQBloc(
            settingsRepository: SettingsRepository(apiClient: mockApiClient),
          );
        },
        act: (bloc) => bloc.add(LoadFAQsEvent()),
        expect: () => [FAQLoading(), isA<FAQError>()],
      );
    });

    group('SearchFAQsEvent', () {
      final List<FAQ> testFaqs = [
        _buildFaq(
          id: '1',
          question: 'What is Flutter?',
          answer: 'Flutter is a UI toolkit',
          category: 'General',
          sortOrder: 1,
        ),
        _buildFaq(
          id: '2',
          question: 'How to use Dart?',
          answer: 'Dart is a programming language',
          category: 'Programming',
          sortOrder: 2,
        ),
        _buildFaq(
          id: '3',
          question: 'What about widgets?',
          answer: 'Widgets are UI components in Flutter',
          category: 'General',
          sortOrder: 3,
        ),
      ];

      blocTest<FAQBloc, FAQState>(
        'filters FAQs by search query in questions',
        build: () => FAQBloc(
          settingsRepository: SettingsRepository(apiClient: mockApiClient),
        ),
        seed: () => FAQLoaded(allFaqs: testFaqs, filteredFaqs: testFaqs),
        act: (bloc) => bloc.add(const SearchFAQsEvent('Flutter')),
        expect: () => [
          FAQLoaded(
            allFaqs: testFaqs,
            filteredFaqs: [testFaqs[0], testFaqs[2]],
            searchQuery: 'Flutter',
          ),
        ],
      );

      blocTest<FAQBloc, FAQState>(
        'filters FAQs by search query in answers',
        build: () => FAQBloc(
          settingsRepository: SettingsRepository(apiClient: mockApiClient),
        ),
        seed: () => FAQLoaded(allFaqs: testFaqs, filteredFaqs: testFaqs),
        act: (bloc) => bloc.add(const SearchFAQsEvent('programming')),
        expect: () => [
          FAQLoaded(
            allFaqs: testFaqs,
            filteredFaqs: [testFaqs[1]],
            searchQuery: 'programming',
          ),
        ],
      );

      blocTest<FAQBloc, FAQState>(
        'returns empty list when no FAQs match search query',
        build: () => FAQBloc(
          settingsRepository: SettingsRepository(apiClient: mockApiClient),
        ),
        seed: () => FAQLoaded(allFaqs: testFaqs, filteredFaqs: testFaqs),
        act: (bloc) => bloc.add(const SearchFAQsEvent('xyz')),
        expect: () => [
          FAQLoaded(
            allFaqs: testFaqs,
            filteredFaqs: <FAQ>[],
            searchQuery: 'xyz',
          ),
        ],
      );

      blocTest<FAQBloc, FAQState>(
        'returns all FAQs when search query is empty',
        build: () => FAQBloc(
          settingsRepository: SettingsRepository(apiClient: mockApiClient),
        ),
        seed: () => FAQLoaded(
          allFaqs: testFaqs,
          filteredFaqs: [testFaqs[0]],
          searchQuery: 'Flutter',
        ),
        act: (bloc) => bloc.add(const SearchFAQsEvent('')),
        expect: () => [
          FAQLoaded(allFaqs: testFaqs, filteredFaqs: testFaqs, searchQuery: ''),
        ],
      );

      blocTest<FAQBloc, FAQState>(
        'does not emit when state is not FAQLoaded',
        build: () => FAQBloc(
          settingsRepository: SettingsRepository(apiClient: mockApiClient),
        ),
        act: (bloc) => bloc.add(const SearchFAQsEvent('Flutter')),
        expect: () => <FAQState>[],
      );
    });

    group('FilterFAQsByCategoryEvent', () {
      final List<FAQ> testFaqs = [
        _buildFaq(
          id: '1',
          question: 'What is Flutter?',
          answer: 'Flutter is a UI toolkit',
          category: 'General',
          sortOrder: 1,
        ),
        _buildFaq(
          id: '2',
          question: 'How to use Dart?',
          answer: 'Dart is a programming language',
          category: 'Programming',
          sortOrder: 2,
        ),
        _buildFaq(
          id: '3',
          question: 'What about widgets?',
          answer: 'Widgets are UI components in Flutter',
          category: 'General',
          sortOrder: 3,
        ),
      ];

      blocTest<FAQBloc, FAQState>(
        'filters FAQs by category',
        build: () => FAQBloc(
          settingsRepository: SettingsRepository(apiClient: mockApiClient),
        ),
        seed: () => FAQLoaded(allFaqs: testFaqs, filteredFaqs: testFaqs),
        act: (bloc) => bloc.add(const FilterFAQsByCategoryEvent('General')),
        expect: () => [
          FAQLoaded(
            allFaqs: testFaqs,
            filteredFaqs: [testFaqs[0], testFaqs[2]],
            selectedCategory: 'General',
          ),
        ],
      );

      blocTest<FAQBloc, FAQState>(
        'returns all FAQs when category is null',
        build: () => FAQBloc(
          settingsRepository: SettingsRepository(apiClient: mockApiClient),
        ),
        seed: () => FAQLoaded(
          allFaqs: testFaqs,
          filteredFaqs: [testFaqs[0]],
          selectedCategory: 'General',
        ),
        act: (bloc) => bloc.add(const FilterFAQsByCategoryEvent(null)),
        expect: () => [
          FAQLoaded(
            allFaqs: testFaqs,
            filteredFaqs: testFaqs,
            selectedCategory: null,
          ),
        ],
      );

      blocTest<FAQBloc, FAQState>(
        'returns all FAQs when category is empty',
        build: () => FAQBloc(
          settingsRepository: SettingsRepository(apiClient: mockApiClient),
        ),
        seed: () => FAQLoaded(
          allFaqs: testFaqs,
          filteredFaqs: [testFaqs[0]],
          selectedCategory: 'General',
        ),
        act: (bloc) => bloc.add(const FilterFAQsByCategoryEvent('')),
        expect: () => [
          FAQLoaded(
            allFaqs: testFaqs,
            filteredFaqs: testFaqs,
            selectedCategory: '',
          ),
        ],
      );

      blocTest<FAQBloc, FAQState>(
        'returns empty list when no FAQs match category',
        build: () => FAQBloc(
          settingsRepository: SettingsRepository(apiClient: mockApiClient),
        ),
        seed: () => FAQLoaded(allFaqs: testFaqs, filteredFaqs: testFaqs),
        act: (bloc) => bloc.add(const FilterFAQsByCategoryEvent('NonExistent')),
        expect: () => [
          FAQLoaded(
            allFaqs: testFaqs,
            filteredFaqs: <FAQ>[],
            selectedCategory: 'NonExistent',
          ),
        ],
      );

      blocTest<FAQBloc, FAQState>(
        'does not emit when state is not FAQLoaded',
        build: () => FAQBloc(
          settingsRepository: SettingsRepository(apiClient: mockApiClient),
        ),
        act: (bloc) => bloc.add(const FilterFAQsByCategoryEvent('General')),
        expect: () => <FAQState>[],
      );
    });

    group('Combined filtering', () {
      final List<FAQ> testFaqs = [
        _buildFaq(
          id: '1',
          question: 'What is Flutter?',
          answer: 'Flutter is a UI toolkit for mobile apps',
          category: 'General',
          sortOrder: 1,
        ),
        _buildFaq(
          id: '2',
          question: 'How to use Dart?',
          answer: 'Dart is a programming language',
          category: 'Programming',
          sortOrder: 2,
        ),
        _buildFaq(
          id: '3',
          question: 'What about Flutter widgets?',
          answer: 'Widgets are UI components in Flutter',
          category: 'General',
          sortOrder: 3,
        ),
      ];

      blocTest<FAQBloc, FAQState>(
        'filters by both search query and category',
        build: () => FAQBloc(
          settingsRepository: SettingsRepository(apiClient: mockApiClient),
        ),
        seed: () => FAQLoaded(
          allFaqs: testFaqs,
          filteredFaqs: testFaqs,
          searchQuery: 'Flutter',
          selectedCategory: 'General',
        ),
        act: (bloc) => bloc.add(const SearchFAQsEvent('widgets')),
        expect: () => [
          FAQLoaded(
            allFaqs: testFaqs,
            filteredFaqs: [testFaqs[2]],
            searchQuery: 'widgets',
            selectedCategory: 'General',
          ),
        ],
      );
    });
  });

  group('FAQEvent', () {
    test('LoadFAQsEvent props are correct', () {
      expect(LoadFAQsEvent().props, equals([]));
    });

    test('SearchFAQsEvent props are correct', () {
      const event = SearchFAQsEvent('test');
      expect(event.props, equals(['test']));
    });

    test('FilterFAQsByCategoryEvent props are correct', () {
      const event = FilterFAQsByCategoryEvent('General');
      expect(event.props, equals(['General']));
    });

    test('FilterFAQsByCategoryEvent with null props are correct', () {
      const event = FilterFAQsByCategoryEvent(null);
      expect(event.props, equals([null]));
    });

    test('events have correct equality', () {
      expect(LoadFAQsEvent(), equals(LoadFAQsEvent()));
      expect(
        const SearchFAQsEvent('test'),
        equals(const SearchFAQsEvent('test')),
      );
      expect(
        const SearchFAQsEvent('test'),
        isNot(equals(const SearchFAQsEvent('other'))),
      );
      expect(
        const FilterFAQsByCategoryEvent('General'),
        equals(const FilterFAQsByCategoryEvent('General')),
      );
      expect(
        const FilterFAQsByCategoryEvent('General'),
        isNot(equals(const FilterFAQsByCategoryEvent('Other'))),
      );
    });
  });

  group('FAQState', () {
    test('FAQInitial props are correct', () {
      expect(FAQInitial().props, equals([]));
    });

    test('FAQLoading props are correct', () {
      expect(FAQLoading().props, equals([]));
    });

    test('FAQError props are correct', () {
      const state = FAQError('Error message');
      expect(state.props, equals(['Error message']));
    });

    test('FAQLoaded props are correct', () {
      final List<FAQ> faqs = [
        _buildFaq(
          id: '1',
          question: 'Q1',
          answer: 'A1',
          category: 'C1',
          sortOrder: 1,
        ),
        _buildFaq(
          id: '2',
          question: 'Q2',
          answer: 'A2',
          category: 'C2',
          sortOrder: 2,
        ),
      ];
      final state = FAQLoaded(
        allFaqs: faqs,
        filteredFaqs: faqs,
        searchQuery: 'test',
        selectedCategory: 'General',
      );
      expect(state.props, equals([faqs, faqs, 'test', 'General']));
    });

    test('FAQLoaded copyWith works correctly', () {
      final List<FAQ> faqs = [
        _buildFaq(
          id: '1',
          question: 'Q1',
          answer: 'A1',
          category: 'C1',
          sortOrder: 1,
        ),
      ];
      final List<FAQ> newFaqs = [
        _buildFaq(
          id: '2',
          question: 'Q2',
          answer: 'A2',
          category: 'C2',
          sortOrder: 2,
        ),
      ];

      final state = FAQLoaded(
        allFaqs: faqs,
        filteredFaqs: faqs,
        searchQuery: 'test',
        selectedCategory: 'General',
      );

      final newState = state.copyWith(
        allFaqs: newFaqs,
        searchQuery: 'new query',
      );

      expect(newState.allFaqs, equals(newFaqs));
      expect(newState.filteredFaqs, equals(faqs)); // unchanged
      expect(newState.searchQuery, equals('new query'));
      expect(newState.selectedCategory, equals('General')); // unchanged
    });

    test('states have correct equality', () {
      expect(FAQInitial(), equals(FAQInitial()));
      expect(FAQLoading(), equals(FAQLoading()));
      expect(const FAQError('test'), equals(const FAQError('test')));
      expect(const FAQError('test'), isNot(equals(const FAQError('other'))));

      final List<FAQ> faqs = [
        _buildFaq(
          id: '1',
          question: 'Q1',
          answer: 'A1',
          category: 'C1',
          sortOrder: 1,
        ),
      ];
      final state1 = FAQLoaded(allFaqs: faqs, filteredFaqs: faqs);
      final state2 = FAQLoaded(allFaqs: faqs, filteredFaqs: faqs);
      final state3 = FAQLoaded(allFaqs: [], filteredFaqs: []);

      expect(state1, equals(state2));
      expect(state1, isNot(equals(state3)));
    });
  });
}
