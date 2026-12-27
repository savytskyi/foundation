import 'dart:async';

import 'package:fake_async/fake_async.dart';
import 'package:flutter_app/blocs/chat/chat_cubit.dart';
import 'package:flutter_app/blocs/chat/chat_state.dart';
import 'package:flutter_app/models/call_config_model.dart';
import 'package:flutter_app/models/chat_config_model.dart';
import 'package:flutter_app/models/chat_room_model.dart';
import 'package:flutter_app/models/message_model.dart';
import 'package:flutter_app/repositories/call_repository.dart';
import 'package:flutter_app/repositories/chat_repository.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/chat_realtime_client.dart';
import 'package:flutter_test/flutter_test.dart';

Message _message(int minute, {String sender = 'other'}) => Message(
  id: 'm$minute',
  senderId: sender,
  content: 'Message $minute',
  timestamp: DateTime.utc(2024, 1, 1, 12, minute),
);

/// Answers like the backend: only messages newer than `after`, oldest first.
class _Server implements ChatRepository {
  final List<Message> messages = [];
  ChatConfig config = const ChatConfig(
    provider: 'polling',
    pollIntervalMs: 1000,
  );
  Object? sendError;
  Completer<void>? gate;
  int polls = 0;
  int reads = 0;
  final requestIds = <String?>[];

  @override
  Future<ChatConfig> getConfig() async => config;

  @override
  Future<ChatRoom> getDefaultRoom() async =>
      const ChatRoom(id: 'r1', participants: []);

  @override
  Future<List<Message>> getMessages(
    String roomId, {
    DateTime? after,
    String? afterId,
    List<String>? readIds,
    int? limit,
  }) async {
    if (readIds != null) {
      return messages
          .where((message) => readIds.contains(message.id) && message.isRead)
          .toList();
    }
    if (after != null) polls++;
    await gate?.future;
    return [
        for (final message in messages)
          if (after == null ||
              message.timestamp.isAfter(after) ||
              (message.timestamp == after &&
                  afterId != null &&
                  message.id.compareTo(afterId) > 0))
            message,
      ].take(limit ?? 50).toList()
      ..sort((a, b) => a.timestamp.compareTo(b.timestamp));
  }

  @override
  Future<Message> sendMessage(
    String roomId,
    String content, {
    String? requestId,
  }) async {
    requestIds.add(requestId);
    if (sendError != null) throw sendError!;
    final message = _message(10, sender: 'me');
    messages.add(message);
    return message;
  }

  @override
  Future<int> markRoomRead(String roomId) async => ++reads;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Calls implements CallRepository {
  @override
  Future<CallConfig> getConfig() async => throw StateError('no calls');

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Realtime implements ChatRealtimeClient {
  int listeners = 0;
  late final StreamController<dynamic> payloads = StreamController.broadcast(
    onListen: () => listeners++,
    onCancel: () => listeners--,
  );

  @override
  Stream<dynamic> subscribeToRoom(String roomId) => payloads.stream;
}

void main() {
  late _Server server;
  late _Realtime realtime;

  setUp(() {
    server = _Server()..messages.add(_message(1));
    realtime = _Realtime();
  });

  ChatCubit createCubit() => ChatCubit(
    chatRepository: server,
    callRepository: _Calls(),
    currentUserId: 'me',
    realtimeClientFactory: (_) => realtime,
  );

  /// Runs [body] with a loaded chat, without real waiting.
  void withChat(void Function(ChatCubit chat, FakeAsync time) body) {
    fakeAsync((time) {
      final chat = createCubit()..load();
      time.flushMicrotasks();
      expect(chat.state.status, ChatStatus.ready);
      body(chat, time);
      chat.close();
      time.flushMicrotasks();
    });
  }

  List<String> ids(ChatCubit chat) => [
    for (final message in chat.state.messages) message.id,
  ];

  void useRealtime() => server.config = const ChatConfig(
    provider: 'pubnub',
    pollIntervalMs: 1000,
    pubnub: PubNubConfig(subscribeKey: 's', uuid: 'me', authKey: 'a'),
  );

  test('sending does not hide what others wrote just before', () {
    withChat((chat, time) {
      server.messages.add(_message(5)); // Not fetched yet.
      chat.send('Hello');
      time.flushMicrotasks();
      expect(ids(chat), ['m1', 'm10']);

      time.elapse(const Duration(seconds: 1));
      expect(ids(chat), ['m1', 'm5', 'm10']);
    });
  });

  test('a failed message is reported and leaves the chat usable', () {
    withChat((chat, time) {
      server.sendError = const ApiException.network();
      String? error;
      chat.send('Hello').then((value) => error = value);
      time.flushMicrotasks();

      expect(error, const ApiException.network().message);
      expect(chat.state.isSending, isFalse);
      expect(chat.state.status, ChatStatus.ready);
      server.sendError = null;
      chat.send('Hello');
      time.flushMicrotasks();
      expect(server.requestIds, [isNotNull, server.requestIds.first]);
      expect(ids(chat), ['m1', 'm10']);
    });
  });

  test('drains multiple pages that share one timestamp', () {
    withChat((chat, time) {
      final timestamp = server.messages.single.timestamp;
      server.messages.addAll(
        List.generate(55, (index) {
          final id = 't${index.toString().padLeft(2, '0')}';
          return Message(
            id: id,
            senderId: 'other',
            content: id,
            timestamp: timestamp,
          );
        }),
      );
      time.elapse(const Duration(seconds: 1));
      expect(server.polls, 2);
      expect(ids(chat), hasLength(56));
      expect(ids(chat).last, 't54');
    });
  });

  test('a slow answer does not pile up requests', () {
    withChat((chat, time) {
      server.gate = Completer<void>();
      time.elapse(const Duration(seconds: 10));
      expect(server.polls, 1);

      server.gate!.complete();
      time.elapse(const Duration(seconds: 1));
      expect(server.polls, 2);
    });
  });

  test('an unreadable payload does not end the conversation', () {
    useRealtime();
    withChat((chat, time) {
      realtime.payloads
        ..add({'id': 7, 'nonsense': true})
        ..add('text')
        ..add(_message(2).toJson());
      time.flushMicrotasks();

      expect(ids(chat), ['m1', 'm2']);
      expect(server.reads, 1);
    });
  });

  test('is quiet in the background and catches up afterwards', () {
    useRealtime();
    withChat((chat, time) {
      expect(realtime.listeners, 1);
      chat.pause();
      time.elapse(const Duration(minutes: 1));
      expect(realtime.listeners, 0);
      expect(server.polls, 0);

      server.messages.add(_message(3)); // Published while nobody listened.
      chat.resume();
      time.flushMicrotasks();
      expect(realtime.listeners, 1);
      expect(ids(chat), ['m1', 'm3']);
    });
  });

  test('asks at intervals when the realtime connection fails', () {
    useRealtime();
    withChat((chat, time) {
      server.messages.add(_message(4));
      realtime.payloads.addError(StateError('gone'));
      time.elapse(const Duration(seconds: 1));

      expect(realtime.listeners, 0);
      expect(ids(chat), ['m1', 'm4']);
    });
  });

  test('closing while loading or polling is harmless', () {
    fakeAsync((time) {
      server.gate = Completer<void>();
      final chat = createCubit()..load();
      time.flushMicrotasks();
      chat.close();
      server.gate!.complete();
      time.elapse(const Duration(seconds: 5));

      expect(server.polls, 0);
      expect(time.pendingTimers, isEmpty);
    });
  });
}
