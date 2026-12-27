import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/services/call_service.dart';
import 'package:flutter_callkit_incoming/entities/entities.dart';
import 'package:mockito/mockito.dart';
import 'package:permission_handler_platform_interface/permission_handler_platform_interface.dart';

import '../blocs/auth/auth_bloc_test.mocks.dart' show MockApiClient;

class _TestPermissionHandler extends PermissionHandlerPlatform {
  _TestPermissionHandler(this.status);

  PermissionStatus status;
  final List<List<Permission>> permissionRequests = [];

  @override
  Future<PermissionStatus> checkPermissionStatus(Permission permission) async {
    return status;
  }

  @override
  Future<ServiceStatus> checkServiceStatus(Permission permission) async {
    return ServiceStatus.enabled;
  }

  @override
  Future<bool> openAppSettings() async {
    return true;
  }

  @override
  Future<Map<Permission, PermissionStatus>> requestPermissions(
    List<Permission> permissions,
  ) async {
    permissionRequests.add(List<Permission>.from(permissions));
    return {for (final permission in permissions) permission: status};
  }

  @override
  Future<bool> shouldShowRequestPermissionRationale(
    Permission permission,
  ) async {
    return false;
  }
}

class _FakeCallKitClient implements CallKitClient {
  final StreamController<CallEvent?> _eventController =
      StreamController.broadcast();
  final List<CallKitParams> shownCalls = [];
  final List<String> endedCalls = [];
  dynamic voipToken;
  Object? voipTokenError;
  Object? showCallError;

  @override
  Stream<CallEvent?> get onEvent => _eventController.stream;

  @override
  Future<dynamic> getDevicePushTokenVoIP() async {
    final error = voipTokenError;
    if (error != null) {
      throw error;
    }
    return voipToken;
  }

  @override
  Future<void> endCall(String callId) async {
    endedCalls.add(callId);
  }

  @override
  Future<void> showCallkitIncoming(CallKitParams params) async {
    final error = showCallError;
    if (error != null) {
      throw error;
    }
    shownCalls.add(params);
  }

  Future<void> addEvent(CallEvent? event) async {
    _eventController.add(event);
    await Future<void>.delayed(Duration.zero);
    await Future<void>.delayed(Duration.zero);
  }

  Future<void> close() async {
    await _eventController.close();
  }
}

Map<String, dynamic> _enabledCallConfigJson() {
  return {
    'enabled': true,
    'provider': 'livekit',
    'pollIntervalMs': 5000,
    'supportsAudio': true,
    'supportsVideo': true,
    'livekit': {'url': 'wss://test.livekit.io'},
  };
}

Map<String, dynamic> _callJson({
  required String id,
  String status = 'ACTIVE',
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
    'token': 'token-$id',
    'livekitUrl': 'wss://test.livekit.io',
  };
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('CallInvite.fromPush', () {
    test('returns null for non-call payloads and missing call ids', () {
      expect(
        CallInvite.fromPush({'type': 'message', 'callId': 'call-1'}),
        isNull,
      );
      expect(CallInvite.fromPush({'type': 'call'}), isNull);
      expect(CallInvite.fromPush({'type': 'call', 'callId': ''}), isNull);
    });

    test('normalizes valid push payload values', () {
      final invite = CallInvite.fromPush({
        'type': 'call',
        'callId': 123,
        'callerName': 'Ada',
        'callerAvatar': 'https://example.com/avatar.png',
        'isVideo': '1',
      });

      expect(invite, isNotNull);
      expect(invite?.callId, '123');
      expect(invite?.callerName, 'Ada');
      expect(invite?.callerAvatar, 'https://example.com/avatar.png');
      expect(invite?.isVideo, isTrue);
    });

    test('uses safe defaults when optional values are absent', () {
      final invite = CallInvite.fromPush({'type': 'call', 'callId': 'call-1'});

      expect(invite, isNotNull);
      expect(invite?.callerName, 'Incoming call');
      expect(invite?.callerAvatar, isNull);
      expect(invite?.isVideo, isFalse);
    });
  });

  group('FlutterCallKitClient', () {
    test('delegates calls to the CallKit plugin channel', () async {
      const channel = MethodChannel('flutter_callkit_incoming');
      final calls = <MethodCall>[];
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(channel, (call) async {
            calls.add(call);
            if (call.method == 'getDevicePushTokenVoIP') {
              return 'voip-token';
            }
            return null;
          });
      addTearDown(() {
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(channel, null);
      });

      final client = FlutterCallKitClient();

      expect(client.onEvent, isA<Stream<CallEvent?>>());
      expect(await client.getDevicePushTokenVoIP(), 'voip-token');
      await client.endCall('call-1');
      await client.showCallkitIncoming(
        const CallKitParams(
          id: 'call-2',
          nameCaller: 'Ada Lovelace',
          appName: 'Flutter App',
          type: 1,
        ),
      );

      expect(calls.map((call) => call.method), [
        'getDevicePushTokenVoIP',
        'endCall',
        'showCallkitIncoming',
      ]);
      expect((calls[1].arguments as Map)['id'], 'call-1');
      expect((calls[2].arguments as Map)['id'], 'call-2');
      expect((calls[2].arguments as Map)['nameCaller'], 'Ada Lovelace');
    });
  });

  group('CallService', () {
    late MockApiClient mockApiClient;
    late CallService service;
    CallScreenArgs? capturedArgs;
    String? capturedError;
    late _FakeCallKitClient callKitClient;
    late _TestPermissionHandler permissionHandler;
    late PermissionHandlerPlatform originalPermissionHandler;

    setUp(() async {
      debugDefaultTargetPlatformOverride = TargetPlatform.android;
      originalPermissionHandler = PermissionHandlerPlatform.instance;
      permissionHandler = _TestPermissionHandler(PermissionStatus.granted);
      PermissionHandlerPlatform.instance = permissionHandler;
      addTearDown(() {
        PermissionHandlerPlatform.instance = originalPermissionHandler;
        debugDefaultTargetPlatformOverride = null;
      });
      mockApiClient = MockApiClient();
      when(mockApiClient.baseUrl).thenReturn('http://test');
      service = CallService.instance;
      await service.reset();
      callKitClient = _FakeCallKitClient();
      service.setCallKitClientForTests(callKitClient);
      addTearDown(callKitClient.close);
      capturedArgs = null;
      capturedError = null;
      service.setNavigationHandler((args) {
        capturedArgs = args;
      });
      service.setErrorHandler((message) {
        capturedError = message;
      });
      await service.setApiClient(mockApiClient);
    });

    test('factory returns the singleton instance', () {
      expect(identical(CallService(), CallService.instance), isTrue);
    });

    test('throws when calls are disabled', () async {
      when(mockApiClient.get('/api/calls/config')).thenAnswer(
        (_) async => {
          'enabled': false,
          'provider': 'none',
          'pollIntervalMs': 5000,
          'supportsAudio': true,
          'supportsVideo': true,
        },
      );

      await expectLater(
        service.startOutgoingCall(participantId: 'user-2', isVideo: true),
        throwsA(
          predicate((error) => error.toString().contains('Calls are disabled')),
        ),
      );
    });

    test('shows incoming CallKit invite from call push payload', () async {
      await service.handleIncomingPush({
        'type': 'call',
        'callId': 'call-incoming',
        'callerName': 'Ada Lovelace',
        'callerAvatar': 'https://example.com/ada.png',
        'isVideo': 'true',
      });

      expect(callKitClient.shownCalls, hasLength(1));
      final params = callKitClient.shownCalls.single;
      expect(params.id, 'call-incoming');
      expect(params.nameCaller, 'Ada Lovelace');
      expect(params.avatar, 'https://example.com/ada.png');
      expect(params.type, 1);
      expect(params.extra, {'callId': 'call-incoming', 'isVideo': true});
      expect(params.ios?.supportsVideo, isTrue);
    });

    test('ends CallKit call from call_end push payload', () async {
      await service.handleIncomingPush({
        'type': 'call_end',
        'callId': 'call-ended',
      });
      await service.handleIncomingPush({'type': 'call_end', 'callId': ''});

      expect(callKitClient.endedCalls, ['call-ended']);
      expect(callKitClient.shownCalls, isEmpty);
    });

    test('ignores malformed incoming push payloads', () async {
      await service.handleIncomingPush({'type': 'message', 'callId': 'call-1'});
      await service.handleIncomingPush({'type': 'call'});

      expect(callKitClient.shownCalls, isEmpty);
      expect(callKitClient.endedCalls, isEmpty);
    });

    test('initialize returns when API client is missing', () async {
      await service.reset();

      await service.initialize();

      expect(service.config, isNull);
      verifyNever(mockApiClient.get('/api/calls/config'));
    });

    test(
      'initialize stores disabled config without starting mobile setup',
      () async {
        when(mockApiClient.get('/api/calls/config')).thenAnswer(
          (_) async => {
            'enabled': false,
            'provider': 'none',
            'pollIntervalMs': 5000,
            'supportsAudio': false,
            'supportsVideo': false,
          },
        );

        await service.initialize();

        expect(service.config?.enabled, isFalse);
        verify(mockApiClient.get('/api/calls/config')).called(1);
      },
    );

    test('initialize contains config load failures', () async {
      when(
        mockApiClient.get('/api/calls/config'),
      ).thenThrow(Exception('config failed'));

      await service.initialize();

      expect(service.config, isNull);
    });

    test('throws when outgoing call starts before API client is set', () async {
      await service.reset();

      await expectLater(
        service.startOutgoingCall(participantId: 'user-2'),
        throwsA(
          predicate(
            (error) =>
                error.toString().contains('Call service is not initialized'),
          ),
        ),
      );
    });

    test('throws when outgoing calls start on desktop', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.macOS;

      await expectLater(
        service.startOutgoingCall(participantId: 'user-2'),
        throwsA(
          predicate(
            (error) =>
                error.toString().contains('Calls are available on mobile only'),
          ),
        ),
      );

      verifyNever(mockApiClient.get('/api/calls/config'));
    });

    test('throws when outgoing call permissions are denied', () async {
      permissionHandler.status = PermissionStatus.denied;
      when(
        mockApiClient.get('/api/calls/config'),
      ).thenAnswer((_) async => _enabledCallConfigJson());

      await expectLater(
        service.startOutgoingCall(participantId: 'user-2', isVideo: true),
        throwsA(
          predicate(
            (error) => error.toString().contains('Permissions are required'),
          ),
        ),
      );

      expect(permissionHandler.permissionRequests.single, [
        Permission.microphone,
        Permission.camera,
      ]);
      verifyNever(mockApiClient.get('/api/calls/busy-status'));
    });

    test('throws when current user is busy', () async {
      when(mockApiClient.get('/api/calls/config')).thenAnswer(
        (_) async => {
          'enabled': true,
          'provider': 'livekit',
          'pollIntervalMs': 5000,
          'supportsAudio': true,
          'supportsVideo': true,
          'livekit': {'url': 'wss://test.livekit.io'},
        },
      );
      when(
        mockApiClient.get('/api/calls/busy-status'),
      ).thenAnswer((_) async => {'busy': true});

      await expectLater(
        service.startOutgoingCall(participantId: 'user-2', isVideo: true),
        throwsA(
          predicate((error) => error.toString().contains('already in a call')),
        ),
      );
    });

    test('throws when recipient is busy', () async {
      when(mockApiClient.get('/api/calls/config')).thenAnswer(
        (_) async => {
          'enabled': true,
          'provider': 'livekit',
          'pollIntervalMs': 5000,
          'supportsAudio': true,
          'supportsVideo': true,
          'livekit': {'url': 'wss://test.livekit.io'},
        },
      );
      when(
        mockApiClient.get('/api/calls/busy-status'),
      ).thenAnswer((_) async => {'busy': false});
      when(
        mockApiClient.get('/api/calls/busy-status?participantId=user-2'),
      ).thenAnswer((_) async => {'busy': true});

      await expectLater(
        service.startOutgoingCall(participantId: 'user-2', isVideo: false),
        throwsA(
          predicate((error) => error.toString().contains('User is busy')),
        ),
      );
    });

    test('navigates to call screen on successful outgoing call', () async {
      when(
        mockApiClient.get('/api/calls/config'),
      ).thenAnswer((_) async => _enabledCallConfigJson());
      when(
        mockApiClient.get('/api/calls/busy-status'),
      ).thenAnswer((_) async => {'busy': false});
      when(
        mockApiClient.get('/api/calls/busy-status?participantId=user-2'),
      ).thenAnswer((_) async => {'busy': false});
      when(
        mockApiClient.post(
          '/api/calls',
          data: {'participantId': 'user-2', 'isVideo': true},
        ),
      ).thenAnswer((_) async => _callJson(id: 'call-1', status: 'RINGING'));

      await service.startOutgoingCall(participantId: 'user-2', isVideo: true);

      expect(capturedArgs, isNotNull);
      expect(capturedArgs?.isOutgoing, isTrue);
      expect(capturedArgs?.call.id, 'call-1');
      expect(capturedArgs?.config.enabled, isTrue);
    });

    test(
      'initialize on iOS syncs VoIP token and handles CallKit stream events',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
        callKitClient.voipToken = 'initial-voip-token';
        when(
          mockApiClient.get('/api/calls/config'),
        ).thenAnswer((_) async => _enabledCallConfigJson());
        when(
          mockApiClient.post('/api/users/push-tokens', data: anyNamed('data')),
        ).thenAnswer((_) async => {'id': 'voip-token-id'});
        when(mockApiClient.post('/api/calls/call-stream/decline')).thenAnswer(
          (_) async => _callJson(id: 'call-stream', status: 'DECLINED'),
        );

        await service.initialize();
        await callKitClient.addEvent(
          CallEvent({'id': 'call-stream'}, Event.actionCallDecline),
        );
        await callKitClient.addEvent(null);

        verify(
          mockApiClient.post(
            '/api/users/push-tokens',
            data: argThat(
              allOf(
                containsPair('token', 'initial-voip-token'),
                containsPair('deviceType', 'IOS'),
                containsPair('pushType', 'APNS_VOIP'),
              ),
              named: 'data',
            ),
          ),
        ).called(1);
        verify(mockApiClient.post('/api/calls/call-stream/decline')).called(1);
      },
    );

    test(
      'CallKit stream contains malformed payloads and handler failures',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
        when(
          mockApiClient.get('/api/calls/config'),
        ).thenAnswer((_) async => _enabledCallConfigJson());
        when(
          mockApiClient.post('/api/calls/call-stream-error/decline'),
        ).thenThrow(Exception('decline failed'));

        await service.initialize();
        await callKitClient.addEvent(
          CallEvent('not-a-map', Event.actionCallDecline),
        );
        await callKitClient.addEvent(
          CallEvent({'id': 'call-stream-error'}, Event.actionCallDecline),
        );

        verify(
          mockApiClient.post('/api/calls/call-stream-error/decline'),
        ).called(1);
        expect(capturedError, isNull);
      },
    );

    test('initialize contains VoIP token sync failures', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      callKitClient.voipTokenError = Exception('voip failed');
      when(
        mockApiClient.get('/api/calls/config'),
      ).thenAnswer((_) async => _enabledCallConfigJson());

      await service.initialize();

      expect(service.config?.enabled, isTrue);
      verifyNever(
        mockApiClient.post('/api/users/push-tokens', data: anyNamed('data')),
      );
    });

    test('register VoIP token failures are contained', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      when(
        mockApiClient.post('/api/users/push-tokens', data: anyNamed('data')),
      ).thenThrow(Exception('register failed'));

      await service.handleCallKitEvent(
        Event.actionDidUpdateDevicePushTokenVoip,
        {'deviceTokenVoIP': 'voip-token'},
      );

      verify(
        mockApiClient.post(
          '/api/users/push-tokens',
          data: argThat(containsPair('token', 'voip-token'), named: 'data'),
        ),
      ).called(1);
    });

    test('incoming poller shows unseen calls once', () async {
      final config = _enabledCallConfigJson()..['pollIntervalMs'] = 1;
      when(
        mockApiClient.get('/api/calls/config'),
      ).thenAnswer((_) async => config);
      when(mockApiClient.get('/api/calls/incoming')).thenAnswer(
        (_) async => [
          _callJson(id: 'expired', status: 'RINGING')..['ringExpiresAt'] = 1,
          _callJson(id: 'terminal', status: 'MISSED'),
          _callJson(id: 'polled-call', status: 'RINGING', isVideo: false)
            ..['ringExpiresAt'] = DateTime.now().millisecondsSinceEpoch + 250,
        ],
      );

      await service.initialize();
      await untilCalled(mockApiClient.get('/api/calls/incoming'));
      await Future<void>.delayed(const Duration(milliseconds: 10));

      expect(callKitClient.shownCalls, hasLength(1));
      final params = callKitClient.shownCalls.single;
      expect(params.id, 'polled-call');
      expect(params.nameCaller, 'Incoming call');
      expect(params.type, 0);
      expect(params.duration, inInclusiveRange(1, 250));
      await service.reset();
    });

    test('incoming poller contains repository failures', () async {
      final config = _enabledCallConfigJson()..['pollIntervalMs'] = 1;
      when(
        mockApiClient.get('/api/calls/config'),
      ).thenAnswer((_) async => config);
      when(
        mockApiClient.get('/api/calls/incoming'),
      ).thenThrow(Exception('incoming failed'));

      await service.initialize();
      await untilCalled(mockApiClient.get('/api/calls/incoming'));
      await Future<void>.delayed(Duration.zero);

      expect(callKitClient.shownCalls, isEmpty);
      await service.reset();
    });

    test('accepts CallKit call and navigates to call screen', () async {
      when(
        mockApiClient.get('/api/calls/config'),
      ).thenAnswer((_) async => _enabledCallConfigJson());
      when(
        mockApiClient.post('/api/calls/call-1/accept'),
      ).thenAnswer((_) async => _callJson(id: 'call-1', isVideo: true));

      await service.handleCallKitEvent(Event.actionCallAccept, {
        'id': 'call-1',
        'extra': {'isVideo': 'yes'},
      });

      expect(capturedArgs, isNotNull);
      expect(capturedArgs?.isOutgoing, isFalse);
      expect(capturedArgs?.call.id, 'call-1');
      expect(capturedArgs?.call.isVideo, isTrue);
      expect(permissionHandler.permissionRequests.single, [
        Permission.microphone,
        Permission.camera,
      ]);
      verify(mockApiClient.post('/api/calls/call-1/accept')).called(1);
    });

    test(
      'reports permission denial and does not accept CallKit call',
      () async {
        permissionHandler.status = PermissionStatus.denied;

        await service.handleCallKitEvent(Event.actionCallAccept, {
          'id': 'call-1',
          'isVideo': true,
        });

        expect(capturedArgs, isNull);
        expect(capturedError, 'Permissions are required to start the call.');
        verifyNever(mockApiClient.get('/api/calls/config'));
        verifyNever(mockApiClient.post('/api/calls/call-1/accept'));
      },
    );

    test('reports accept failures through error handler', () async {
      when(
        mockApiClient.get('/api/calls/config'),
      ).thenAnswer((_) async => _enabledCallConfigJson());
      when(
        mockApiClient.post('/api/calls/call-1/accept'),
      ).thenThrow(Exception('accept failed'));

      await service.handleCallKitEvent(Event.actionCallAccept, {
        'id': 'call-1',
        'isVideo': false,
      });

      expect(capturedArgs, isNull);
      expect(capturedError, 'Call failed. Please try again.');
      verify(mockApiClient.post('/api/calls/call-1/accept')).called(1);
    });

    test('uses body type value when resolving CallKit video flag', () async {
      when(
        mockApiClient.get('/api/calls/config'),
      ).thenAnswer((_) async => _enabledCallConfigJson());
      when(
        mockApiClient.post('/api/calls/call-typed/accept'),
      ).thenAnswer((_) async => _callJson(id: 'call-typed', isVideo: true));

      await service.handleCallKitEvent(Event.actionCallAccept, {
        'id': 'call-typed',
        'type': 'on',
      });

      expect(capturedArgs?.call.id, 'call-typed');
      expect(permissionHandler.permissionRequests.single, [
        Permission.microphone,
        Permission.camera,
      ]);
    });

    test(
      'ignores CallKit events with missing call id or empty VoIP token',
      () async {
        await service.handleCallKitEvent(
          Event.actionDidUpdateDevicePushTokenVoip,
          {'deviceTokenVoIP': ''},
        );
        await service.handleCallKitEvent(Event.actionCallAccept, {});
        await service.handleCallKitEvent(Event.actionCallDecline, {});
        await service.handleCallKitEvent(Event.actionCallTimeout, {});
        await service.handleCallKitEvent(Event.actionCallEnded, {});

        verifyNever(
          mockApiClient.post('/api/users/push-tokens', data: anyNamed('data')),
        );
        verifyNever(mockApiClient.get('/api/calls/config'));
      },
    );

    test('declines and ends CallKit calls through the repository', () async {
      when(
        mockApiClient.post('/api/calls/call-1/decline'),
      ).thenAnswer((_) async => _callJson(id: 'call-1', status: 'DECLINED'));
      when(
        mockApiClient.post('/api/calls/call-1/end'),
      ).thenAnswer((_) async => _callJson(id: 'call-1', status: 'ENDED'));

      await service.handleCallKitEvent(Event.actionCallDecline, {
        'id': 'call-1',
      });
      await service.handleCallKitEvent(Event.actionCallEnded, {
        'callId': 'call-1',
      });

      verify(mockApiClient.post('/api/calls/call-1/decline')).called(1);
      verify(mockApiClient.post('/api/calls/call-1/end')).called(1);
    });

    test('queues CallKit events until an API client is available', () async {
      await service.reset();
      capturedArgs = null;
      service.setNavigationHandler((args) {
        capturedArgs = args;
      });
      when(
        mockApiClient.get('/api/calls/config'),
      ).thenAnswer((_) async => _enabledCallConfigJson());
      when(
        mockApiClient.post('/api/calls/call-queued/accept'),
      ).thenAnswer((_) async => _callJson(id: 'call-queued', isVideo: false));

      await service.handleCallKitEvent(Event.actionCallAccept, {
        'callId': 'call-queued',
        'isVideo': 0,
      });

      expect(capturedArgs, isNull);

      await service.setApiClient(mockApiClient);

      expect(capturedArgs, isNotNull);
      expect(capturedArgs?.call.id, 'call-queued');
      expect(capturedArgs?.call.isVideo, isFalse);
      expect(permissionHandler.permissionRequests.single, [
        Permission.microphone,
      ]);
      verify(mockApiClient.post('/api/calls/call-queued/accept')).called(1);
    });

    test('marks call as missed on CallKit timeout', () async {
      when(mockApiClient.post('/api/calls/call-1/miss')).thenAnswer(
        (_) async => {
          'id': 'call-1',
          'roomName': 'call-call-1',
          'status': 'MISSED',
          'isVideo': false,
          'createdById': 'user-1',
          'createdAt': DateTime.utc(2024, 1, 1).toIso8601String(),
          'updatedAt': DateTime.utc(2024, 1, 1, 0, 1).toIso8601String(),
          'participants': [],
        },
      );

      await service.handleCallKitEvent(Event.actionCallTimeout, {
        'id': 'call-1',
      });

      verify(mockApiClient.post('/api/calls/call-1/miss')).called(1);
    });

    test('unregisters registered iOS VoIP token', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      when(
        mockApiClient.post('/api/users/push-tokens', data: anyNamed('data')),
      ).thenAnswer((_) async => {'id': 'voip-token-id'});
      when(
        mockApiClient.delete('/api/users/push-tokens/voip-token-id'),
      ).thenAnswer((_) async {});

      await service.handleCallKitEvent(
        Event.actionDidUpdateDevicePushTokenVoip,
        {'deviceTokenVoIP': 'voip-token'},
      );
      await service.unregisterVoipToken();

      verify(
        mockApiClient.post(
          '/api/users/push-tokens',
          data: argThat(
            allOf(
              containsPair('token', 'voip-token'),
              containsPair('deviceType', 'IOS'),
              containsPair('pushType', 'APNS_VOIP'),
            ),
            named: 'data',
          ),
        ),
      ).called(1);
      verify(
        mockApiClient.delete('/api/users/push-tokens/voip-token-id'),
      ).called(1);
    });

    test('unregisterVoipToken contains delete failures', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      when(
        mockApiClient.post('/api/users/push-tokens', data: anyNamed('data')),
      ).thenAnswer((_) async => {'id': 'voip-token-id'});
      when(
        mockApiClient.delete('/api/users/push-tokens/voip-token-id'),
      ).thenThrow(Exception('delete failed'));

      await service.handleCallKitEvent(
        Event.actionDidUpdateDevicePushTokenVoip,
        {'deviceTokenVoIP': 'voip-token'},
      );
      await service.unregisterVoipToken();

      verify(
        mockApiClient.delete('/api/users/push-tokens/voip-token-id'),
      ).called(1);
    });

    test(
      'unregisterVoipToken looks up backend token id when only device token exists',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
        callKitClient.voipToken = 'device-voip-token';
        when(mockApiClient.get('/api/users/push-tokens')).thenAnswer(
          (_) async => [
            'not-a-token',
            {
              'id': 'fcm-token-id',
              'token': 'device-voip-token',
              'pushType': 'FCM',
            },
            {
              'id': 'voip-token-id',
              'token': 'device-voip-token',
              'pushType': 'APNS_VOIP',
            },
          ],
        );
        when(
          mockApiClient.delete('/api/users/push-tokens/voip-token-id'),
        ).thenAnswer((_) async {});

        await service.unregisterVoipToken();

        verify(mockApiClient.get('/api/users/push-tokens')).called(1);
        verify(
          mockApiClient.delete('/api/users/push-tokens/voip-token-id'),
        ).called(1);
        verifyNever(
          mockApiClient.delete('/api/users/push-tokens/fcm-token-id'),
        );
      },
    );

    test('unregisterVoipToken contains backend lookup failures', () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      callKitClient.voipToken = 'device-voip-token';
      when(
        mockApiClient.get('/api/users/push-tokens'),
      ).thenThrow(Exception('lookup failed'));

      await service.unregisterVoipToken();

      verify(mockApiClient.get('/api/users/push-tokens')).called(1);
      verifyNever(mockApiClient.delete(any));
    });

    test(
      'looks up VoIP token id when cached id is for previous token',
      () async {
        debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
        var postCount = 0;
        when(
          mockApiClient.post('/api/users/push-tokens', data: anyNamed('data')),
        ).thenAnswer((_) async {
          postCount += 1;
          return postCount == 1 ? {'id': 'old-voip-token-id'} : {};
        });
        when(mockApiClient.get('/api/users/push-tokens')).thenAnswer(
          (_) async => [
            {
              'id': 'old-voip-token-id',
              'token': 'old-voip-token',
              'pushType': 'APNS_VOIP',
            },
            {
              'id': 'new-voip-token-id',
              'token': 'new-voip-token',
              'pushType': 'APNS_VOIP',
            },
          ],
        );
        when(
          mockApiClient.delete('/api/users/push-tokens/new-voip-token-id'),
        ).thenAnswer((_) async {});

        await service.handleCallKitEvent(
          Event.actionDidUpdateDevicePushTokenVoip,
          {'deviceTokenVoIP': 'old-voip-token'},
        );
        await service.handleCallKitEvent(
          Event.actionDidUpdateDevicePushTokenVoip,
          {'deviceTokenVoIP': 'new-voip-token'},
        );
        await service.unregisterVoipToken();

        verify(mockApiClient.get('/api/users/push-tokens')).called(1);
        verify(
          mockApiClient.delete('/api/users/push-tokens/new-voip-token-id'),
        ).called(1);
        verifyNever(
          mockApiClient.delete('/api/users/push-tokens/old-voip-token-id'),
        );
      },
    );
  });
}
