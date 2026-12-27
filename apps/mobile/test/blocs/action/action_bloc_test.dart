import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/annotations.dart';
import 'package:mockito/mockito.dart';
import 'package:bloc_test/bloc_test.dart';
import 'package:flutter_app/blocs/action/action_bloc.dart';
import 'package:flutter_app/blocs/action/action_event.dart';
import 'package:flutter_app/blocs/action/action_state.dart';
import 'package:flutter_app/services/api_client.dart';

import 'action_bloc_test.mocks.dart';

@GenerateMocks([ApiClient])
void main() {
  group('ActionBloc', () {
    late MockApiClient mockApiClient;

    setUp(() {
      mockApiClient = MockApiClient();
    });
    tearDown(resetMockitoState);

    test('initial state is ActionInitial', () {
      final actionBloc = ActionBloc(apiClient: mockApiClient);
      expect(actionBloc.state, ActionInitial());
      actionBloc.close();
    });

    group('TestPushNotificationEvent', () {
      blocTest<ActionBloc, ActionState>(
        'emits [ActionLoading, ActionSuccess] when test push notification succeeds',
        build: () {
          when(mockApiClient.post(any, data: anyNamed('data'))).thenAnswer(
            (_) async => {'message': 'Push notification sent successfully'},
          );
          return ActionBloc(apiClient: mockApiClient);
        },
        act: (bloc) => bloc.add(
          const TestPushNotificationEvent(
            title: 'Test Title',
            body: 'Test Body',
            route: '/test-route',
          ),
        ),
        expect: () => [
          ActionLoading(),
          const ActionSuccess('Push notification sent successfully'),
        ],
      );

      blocTest<ActionBloc, ActionState>(
        'emits [ActionLoading, ActionSuccess] with default message when API response has no message',
        build: () {
          when(
            mockApiClient.post(any, data: anyNamed('data')),
          ).thenAnswer((_) async => {});
          return ActionBloc(apiClient: mockApiClient);
        },
        act: (bloc) => bloc.add(
          const TestPushNotificationEvent(
            title: 'Test Title',
            body: 'Test Body',
            route: '/test-route',
          ),
        ),
        expect: () => [
          ActionLoading(),
          const ActionSuccess('Push notification scheduled'),
        ],
      );

      blocTest<ActionBloc, ActionState>(
        'emits default success message when API response is not a JSON object',
        build: () {
          when(
            mockApiClient.post(any, data: anyNamed('data')),
          ).thenAnswer((_) async => 'queued');
          return ActionBloc(apiClient: mockApiClient);
        },
        act: (bloc) => bloc.add(
          const TestPushNotificationEvent(
            title: 'Test Title',
            body: 'Test Body',
            route: '/test-route',
          ),
        ),
        expect: () => [
          ActionLoading(),
          const ActionSuccess('Push notification scheduled'),
        ],
      );

      blocTest<ActionBloc, ActionState>(
        'emits [ActionLoading, ActionError] when test push notification fails',
        build: () {
          when(
            mockApiClient.post(any, data: anyNamed('data')),
          ).thenThrow(Exception('Network error'));
          return ActionBloc(apiClient: mockApiClient);
        },
        act: (bloc) => bloc.add(
          const TestPushNotificationEvent(
            title: 'Test Title',
            body: 'Test Body',
            route: '/test-route',
          ),
        ),
        expect: () => [ActionLoading(), const ActionError('Network error')],
      );

      blocTest<ActionBloc, ActionState>(
        'verifies correct API call is made',
        build: () {
          when(
            mockApiClient.post(any, data: anyNamed('data')),
          ).thenAnswer((_) async => {'message': 'Success'});
          return ActionBloc(apiClient: mockApiClient);
        },
        act: (bloc) => bloc.add(
          const TestPushNotificationEvent(
            title: 'Custom Title',
            body: 'Custom Body',
            route: '/custom-route',
          ),
        ),
        verify: (_) {
          verify(
            mockApiClient.post(
              '/api/users/debug-push-delayed',
              data: argThat(
                equals({
                  'title': 'Custom Title',
                  'body': 'Custom Body',
                  'route': '/custom-route',
                }),
                named: 'data',
              ),
            ),
          ).called(1);
        },
      );
    });
  });

  group('ActionEvent', () {
    group('TestPushNotificationEvent', () {
      test('props returns correct values', () {
        const event = TestPushNotificationEvent(
          title: 'Test Title',
          body: 'Test Body',
          route: '/test-route',
        );

        expect(event.props, ['Test Title', 'Test Body', '/test-route']);
      });

      test('equality works correctly', () {
        const event1 = TestPushNotificationEvent(
          title: 'Test Title',
          body: 'Test Body',
          route: '/test-route',
        );

        const event2 = TestPushNotificationEvent(
          title: 'Test Title',
          body: 'Test Body',
          route: '/test-route',
        );

        const event3 = TestPushNotificationEvent(
          title: 'Different Title',
          body: 'Test Body',
          route: '/test-route',
        );

        expect(event1, equals(event2));
        expect(event1, isNot(equals(event3)));
      });
    });
  });

  group('ActionState', () {
    test('ActionInitial has no props', () {
      final state = ActionInitial();
      expect(state.props, isEmpty);
    });

    test('ActionLoading has no props', () {
      final state = ActionLoading();
      expect(state.props, isEmpty);
    });

    group('ActionSuccess', () {
      test('props returns message', () {
        const state = ActionSuccess('Success message');
        expect(state.props, ['Success message']);
      });

      test('equality works correctly', () {
        const state1 = ActionSuccess('Success message');
        const state2 = ActionSuccess('Success message');
        const state3 = ActionSuccess('Different message');

        expect(state1, equals(state2));
        expect(state1, isNot(equals(state3)));
      });
    });

    group('ActionError', () {
      test('props returns message', () {
        const state = ActionError('Error message');
        expect(state.props, ['Error message']);
      });

      test('equality works correctly', () {
        const state1 = ActionError('Error message');
        const state2 = ActionError('Error message');
        const state3 = ActionError('Different error');

        expect(state1, equals(state2));
        expect(state1, isNot(equals(state3)));
      });
    });
  });
}
