import 'package:flutter_app/repositories/settings_repository.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:bloc_test/bloc_test.dart';
import 'package:mockito/mockito.dart';
import 'package:flutter_app/blocs/support/support_bloc.dart';
import 'package:flutter_app/blocs/support/support_event.dart';
import 'package:flutter_app/blocs/support/support_state.dart';

import '../auth/auth_bloc_test.mocks.dart' show MockApiClient;

void main() {
  group('SupportBloc', () {
    late MockApiClient mockApiClient;

    setUp(() {
      mockApiClient = MockApiClient();
    });
    tearDown(resetMockitoState);

    test('initial state is SupportInitial', () {
      final supportBloc = SupportBloc(
        settingsRepository: SettingsRepository(apiClient: mockApiClient),
      );
      expect(supportBloc.state, isA<SupportInitial>());
      supportBloc.close();
    });

    group('SubmitSupportRequestEvent', () {
      const testTitle = 'Test Support Request';
      const testEmail = 'test@example.com';
      const testDescription = 'This is a test support request description';

      blocTest<SupportBloc, SupportState>(
        'emits [SupportSubmitting, SupportSubmitted] when support request is successful',
        build: () {
          when(
            mockApiClient.post(any, data: anyNamed('data')),
          ).thenAnswer((_) async => {});
          return SupportBloc(
            settingsRepository: SettingsRepository(apiClient: mockApiClient),
          );
        },
        act: (bloc) => bloc.add(
          const SubmitSupportRequestEvent(
            title: testTitle,
            email: testEmail,
            description: testDescription,
            isBugReport: false,
          ),
        ),
        expect: () => [
          SupportSubmitting(),
          const SupportSubmitted('Support request submitted successfully'),
        ],
      );

      blocTest<SupportBloc, SupportState>(
        'emits [SupportSubmitting, SupportSubmitted] with bug report message when isBugReport is true',
        build: () {
          when(
            mockApiClient.post(any, data: anyNamed('data')),
          ).thenAnswer((_) async => {});
          return SupportBloc(
            settingsRepository: SettingsRepository(apiClient: mockApiClient),
          );
        },
        act: (bloc) => bloc.add(
          const SubmitSupportRequestEvent(
            title: testTitle,
            email: testEmail,
            description: testDescription,
            isBugReport: true,
          ),
        ),
        expect: () => [
          SupportSubmitting(),
          const SupportSubmitted('Bug report submitted successfully'),
        ],
      );

      blocTest<SupportBloc, SupportState>(
        'emits [SupportSubmitting, SupportError] when API call fails',
        build: () {
          when(
            mockApiClient.post(any, data: anyNamed('data')),
          ).thenThrow(Exception('Network error'));
          return SupportBloc(
            settingsRepository: SettingsRepository(apiClient: mockApiClient),
          );
        },
        act: (bloc) => bloc.add(
          const SubmitSupportRequestEvent(
            title: testTitle,
            email: testEmail,
            description: testDescription,
            isBugReport: false,
          ),
        ),
        expect: () => [
          SupportSubmitting(),
          const SupportError('Failed to submit request. Please try again.'),
        ],
      );

      blocTest<SupportBloc, SupportState>(
        'calls API with correct data for support request',
        build: () {
          when(
            mockApiClient.post(any, data: anyNamed('data')),
          ).thenAnswer((_) async => {});
          return SupportBloc(
            settingsRepository: SettingsRepository(apiClient: mockApiClient),
          );
        },
        act: (bloc) => bloc.add(
          const SubmitSupportRequestEvent(
            title: testTitle,
            email: testEmail,
            description: testDescription,
            isBugReport: false,
          ),
        ),
        verify: (bloc) {
          verify(
            mockApiClient.post(
              '/api/settings/support',
              data: argThat(
                equals({
                  'title': testTitle,
                  'email': testEmail,
                  'description': testDescription,
                  'isBugReport': false,
                }),
                named: 'data',
              ),
            ),
          ).called(1);
        },
      );

      blocTest<SupportBloc, SupportState>(
        'calls API with correct data for bug report',
        build: () {
          when(
            mockApiClient.post(any, data: anyNamed('data')),
          ).thenAnswer((_) async => {});
          return SupportBloc(
            settingsRepository: SettingsRepository(apiClient: mockApiClient),
          );
        },
        act: (bloc) => bloc.add(
          const SubmitSupportRequestEvent(
            title: testTitle,
            email: testEmail,
            description: testDescription,
            isBugReport: true,
          ),
        ),
        verify: (bloc) {
          verify(
            mockApiClient.post(
              '/api/settings/support',
              data: argThat(
                equals({
                  'title': testTitle,
                  'email': testEmail,
                  'description': testDescription,
                  'isBugReport': true,
                }),
                named: 'data',
              ),
            ),
          ).called(1);
        },
      );

      blocTest<SupportBloc, SupportState>(
        'handles request without email',
        build: () {
          when(
            mockApiClient.post(any, data: anyNamed('data')),
          ).thenAnswer((_) async => {});
          return SupportBloc(
            settingsRepository: SettingsRepository(apiClient: mockApiClient),
          );
        },
        act: (bloc) => bloc.add(
          const SubmitSupportRequestEvent(
            title: testTitle,
            email: null,
            description: testDescription,
            isBugReport: false,
          ),
        ),
        verify: (bloc) {
          verify(
            mockApiClient.post(
              '/api/settings/support',
              data: argThat(
                equals({
                  'title': testTitle,
                  'description': testDescription,
                  'isBugReport': false,
                }),
                named: 'data',
              ),
            ),
          ).called(1);
        },
        expect: () => [
          SupportSubmitting(),
          const SupportSubmitted('Support request submitted successfully'),
        ],
      );
    });
  });

  group('SupportEvent', () {
    test('SubmitSupportRequestEvent props are correct', () {
      const event = SubmitSupportRequestEvent(
        title: 'Test Title',
        email: 'test@example.com',
        description: 'Test Description',
        isBugReport: true,
      );
      expect(
        event.props,
        equals(['Test Title', 'test@example.com', 'Test Description', true]),
      );
    });

    test('SubmitSupportRequestEvent with null email props are correct', () {
      const event = SubmitSupportRequestEvent(
        title: 'Test Title',
        email: null,
        description: 'Test Description',
        isBugReport: false,
      );
      expect(
        event.props,
        equals(['Test Title', null, 'Test Description', false]),
      );
    });

    test('SubmitSupportRequestEvent equality works correctly', () {
      const event1 = SubmitSupportRequestEvent(
        title: 'Test Title',
        email: 'test@example.com',
        description: 'Test Description',
        isBugReport: true,
      );
      const event2 = SubmitSupportRequestEvent(
        title: 'Test Title',
        email: 'test@example.com',
        description: 'Test Description',
        isBugReport: true,
      );
      const event3 = SubmitSupportRequestEvent(
        title: 'Different Title',
        email: 'test@example.com',
        description: 'Test Description',
        isBugReport: true,
      );

      expect(event1, equals(event2));
      expect(event1, isNot(equals(event3)));
    });
  });

  group('SupportState', () {
    test('SupportInitial props are correct', () {
      expect(SupportInitial().props, equals([]));
    });

    test('SupportSubmitting props are correct', () {
      expect(SupportSubmitting().props, equals([]));
    });

    test('SupportSubmitted props are correct', () {
      const state = SupportSubmitted('Success message');
      expect(state.props, equals(['Success message']));
    });

    test('SupportError props are correct', () {
      const state = SupportError('Error message');
      expect(state.props, equals(['Error message']));
    });

    test('states have correct equality', () {
      expect(SupportInitial(), equals(SupportInitial()));
      expect(SupportSubmitting(), equals(SupportSubmitting()));
      expect(
        const SupportSubmitted('test'),
        equals(const SupportSubmitted('test')),
      );
      expect(
        const SupportSubmitted('test'),
        isNot(equals(const SupportSubmitted('other'))),
      );
      expect(const SupportError('test'), equals(const SupportError('test')));
      expect(
        const SupportError('test'),
        isNot(equals(const SupportError('other'))),
      );
    });
  });
}
