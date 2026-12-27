import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/call_config_model.dart';
import 'package:flutter_app/models/call_session_model.dart';
import 'package:flutter_app/repositories/call_repository.dart';
import 'package:mockito/mockito.dart';

import '../blocs/auth/auth_bloc_test.mocks.dart' show MockApiClient;

Map<String, dynamic> _buildCallPayload({
  String id = 'call-1',
  String status = 'RINGING',
  bool isVideo = true,
}) {
  return {
    'id': id,
    'roomName': 'call-$id',
    'status': status,
    'isVideo': isVideo,
    'createdById': 'user-1',
    'createdAt': DateTime.utc(2024, 1, 1).toIso8601String(),
    'updatedAt': DateTime.utc(2024, 1, 1, 0, 1).toIso8601String(),
    'participants': [],
  };
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('CallRepository', () {
    late MockApiClient mockApiClient;
    late CallRepository repository;

    setUp(() {
      mockApiClient = MockApiClient();
      when(mockApiClient.baseUrl).thenReturn('http://test');
      repository = CallRepository(apiClient: mockApiClient);
    });

    test('getConfig returns parsed config', () async {
      when(mockApiClient.get('/api/calls/config')).thenAnswer(
        (_) async => {
          'enabled': true,
          'provider': 'livekit',
          'pollIntervalMs': 3000,
          'supportsAudio': true,
          'supportsVideo': false,
          'livekit': {'url': 'wss://livekit.test'},
        },
      );

      final config = await repository.getConfig();

      expect(config, isA<CallConfig>());
      expect(config.enabled, isTrue);
      expect(config.provider, 'livekit');
      expect(config.pollIntervalMs, 3000);
      expect(config.supportsVideo, isFalse);
      expect(config.livekit?.url, 'wss://livekit.test');
      verify(mockApiClient.get('/api/calls/config')).called(1);
    });

    test('createCall posts payload and returns call session', () async {
      final payload = _buildCallPayload(id: 'call-1', status: 'RINGING');

      when(
        mockApiClient.post(
          '/api/calls',
          data: {'participantId': 'user-2', 'isVideo': true},
        ),
      ).thenAnswer((_) async => payload);

      final call = await repository.createCall(
        participantId: 'user-2',
        isVideo: true,
      );

      expect(call, isA<CallSession>());
      expect(call.id, 'call-1');
      expect(call.isVideo, isTrue);
      verify(
        mockApiClient.post(
          '/api/calls',
          data: {'participantId': 'user-2', 'isVideo': true},
        ),
      ).called(1);
    });

    test('missCall posts to miss endpoint and returns call session', () async {
      final payload = _buildCallPayload(
        id: 'call-1',
        status: 'MISSED',
        isVideo: false,
      );

      when(
        mockApiClient.post('/api/calls/call-1/miss'),
      ).thenAnswer((_) async => payload);

      final call = await repository.missCall('call-1');

      expect(call, isA<CallSession>());
      expect(call.status, 'MISSED');
      verify(mockApiClient.post('/api/calls/call-1/miss')).called(1);
    });

    test('getIncomingCalls returns parsed list', () async {
      when(mockApiClient.get('/api/calls/incoming')).thenAnswer(
        (_) async => [
          _buildCallPayload(id: 'call-1', status: 'RINGING'),
          _buildCallPayload(id: 'call-2', status: 'ACTIVE'),
        ],
      );

      final calls = await repository.getIncomingCalls();

      expect(calls, hasLength(2));
      expect(calls.first.id, 'call-1');
      expect(calls.last.status, 'ACTIVE');
      verify(mockApiClient.get('/api/calls/incoming')).called(1);
    });

    test(
      'getIncomingCalls returns an empty list when API returns null',
      () async {
        when(
          mockApiClient.get('/api/calls/incoming'),
        ).thenAnswer((_) async => null);

        final calls = await repository.getIncomingCalls();

        expect(calls, isEmpty);
        verify(mockApiClient.get('/api/calls/incoming')).called(1);
      },
    );

    test('getCall retrieves call session by id', () async {
      when(mockApiClient.get('/api/calls/call-2')).thenAnswer(
        (_) async => _buildCallPayload(id: 'call-2', status: 'ACTIVE'),
      );

      final call = await repository.getCall('call-2');

      expect(call.id, 'call-2');
      expect(call.status, 'ACTIVE');
      verify(mockApiClient.get('/api/calls/call-2')).called(1);
    });

    test('acceptCall posts to accept endpoint', () async {
      when(mockApiClient.post('/api/calls/call-3/accept')).thenAnswer(
        (_) async => _buildCallPayload(id: 'call-3', status: 'ACTIVE'),
      );

      final call = await repository.acceptCall('call-3');

      expect(call.status, 'ACTIVE');
      verify(mockApiClient.post('/api/calls/call-3/accept')).called(1);
    });

    test('declineCall posts to decline endpoint', () async {
      when(mockApiClient.post('/api/calls/call-4/decline')).thenAnswer(
        (_) async => _buildCallPayload(id: 'call-4', status: 'DECLINED'),
      );

      final call = await repository.declineCall('call-4');

      expect(call.status, 'DECLINED');
      verify(mockApiClient.post('/api/calls/call-4/decline')).called(1);
    });

    test('endCall posts to end endpoint', () async {
      when(mockApiClient.post('/api/calls/call-5/end')).thenAnswer(
        (_) async => _buildCallPayload(id: 'call-5', status: 'ENDED'),
      );

      final call = await repository.endCall('call-5');

      expect(call.status, 'ENDED');
      verify(mockApiClient.post('/api/calls/call-5/end')).called(1);
    });

    test('getBusyStatus returns busy true for self', () async {
      when(
        mockApiClient.get('/api/calls/busy-status'),
      ).thenAnswer((_) async => {'busy': true});

      final busy = await repository.getBusyStatus();

      expect(busy, isTrue);
      verify(mockApiClient.get('/api/calls/busy-status')).called(1);
    });

    test('getBusyStatus includes participantId query', () async {
      when(
        mockApiClient.get('/api/calls/busy-status?participantId=user-2'),
      ).thenAnswer((_) async => {'busy': false});

      final busy = await repository.getBusyStatus(participantId: 'user-2');

      expect(busy, isFalse);
      verify(
        mockApiClient.get('/api/calls/busy-status?participantId=user-2'),
      ).called(1);
    });

    test('getBusyStatus returns false when response is not a map', () async {
      when(
        mockApiClient.get('/api/calls/busy-status'),
      ).thenAnswer((_) async => 'invalid');

      final busy = await repository.getBusyStatus();

      expect(busy, isFalse);
    });

    test('createCall propagates API failures', () async {
      final error = StateError('create failed');
      when(
        mockApiClient.post(
          '/api/calls',
          data: {'participantId': 'user-2', 'isVideo': false},
        ),
      ).thenAnswer((_) async => throw error);

      await expectLater(
        repository.createCall(participantId: 'user-2', isVideo: false),
        throwsA(same(error)),
      );
      verify(
        mockApiClient.post(
          '/api/calls',
          data: {'participantId': 'user-2', 'isVideo': false},
        ),
      ).called(1);
    });

    test('getIncomingCalls propagates API failures', () async {
      final error = StateError('incoming failed');
      when(
        mockApiClient.get('/api/calls/incoming'),
      ).thenAnswer((_) async => throw error);

      await expectLater(repository.getIncomingCalls(), throwsA(same(error)));
      verify(mockApiClient.get('/api/calls/incoming')).called(1);
    });

    test('getCall propagates API failures', () async {
      final error = StateError('get failed');
      when(
        mockApiClient.get('/api/calls/call-2'),
      ).thenAnswer((_) async => throw error);

      await expectLater(repository.getCall('call-2'), throwsA(same(error)));
      verify(mockApiClient.get('/api/calls/call-2')).called(1);
    });

    test('declineCall propagates API failures', () async {
      final error = StateError('decline failed');
      when(
        mockApiClient.post('/api/calls/call-4/decline'),
      ).thenAnswer((_) async => throw error);

      await expectLater(repository.declineCall('call-4'), throwsA(same(error)));
      verify(mockApiClient.post('/api/calls/call-4/decline')).called(1);
    });

    test('missCall propagates API failures', () async {
      final error = StateError('miss failed');
      when(
        mockApiClient.post('/api/calls/call-1/miss'),
      ).thenAnswer((_) async => throw error);

      await expectLater(repository.missCall('call-1'), throwsA(same(error)));
      verify(mockApiClient.post('/api/calls/call-1/miss')).called(1);
    });

    test('getBusyStatus propagates API failures', () async {
      final error = StateError('busy failed');
      when(
        mockApiClient.get('/api/calls/busy-status?participantId=user-2'),
      ).thenAnswer((_) async => throw error);

      await expectLater(
        repository.getBusyStatus(participantId: 'user-2'),
        throwsA(same(error)),
      );
      verify(
        mockApiClient.get('/api/calls/busy-status?participantId=user-2'),
      ).called(1);
    });
  });
}
