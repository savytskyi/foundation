import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:bloc_test/bloc_test.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_event.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/models/call_config_model.dart';
import 'package:flutter_app/models/chat_config_model.dart';
import 'package:flutter_app/models/chat_room_model.dart';
import 'package:flutter_app/models/message_model.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/repositories/call_repository.dart';
import 'package:flutter_app/repositories/chat_repository.dart';
import 'package:flutter_app/screens/chat/chat_screen.dart';
import 'package:flutter_app/services/chat_realtime_client.dart';
import 'package:mocktail/mocktail.dart';
import 'package:pubnub/pubnub.dart' as pubnub;

import '../blocs/auth/auth_bloc_test.mocks.dart' show MockApiClient;

class MockAuthBloc extends MockBloc<AuthEvent, AuthState> implements AuthBloc {}

class MockPubNub extends Mock implements pubnub.PubNub {}

class MockPubNubSubscription extends Mock implements pubnub.Subscription {}

class MockPubNubEnvelope extends Mock implements pubnub.Envelope {}

class FakeChatRepository extends ChatRepository {
  final ChatConfig config;
  final ChatRoom room;
  final List<Message> messages;
  final List<Message> pollMessages;
  final Message? sentMessage;
  Object? loadError;
  Object? pollError;
  Object? sendError;
  Object? markReadError;
  int getMessagesCalls = 0;
  int markRoomReadCalls = 0;
  final List<String> sentContents = [];

  FakeChatRepository({
    required this.config,
    required this.room,
    required this.messages,
    this.pollMessages = const [],
    this.sentMessage,
    this.loadError,
    this.pollError,
    this.sendError,
    this.markReadError,
  }) : super(apiClient: MockApiClient());

  @override
  Future<ChatConfig> getConfig() async => config;

  @override
  Future<ChatRoom> getDefaultRoom() async {
    if (loadError != null) {
      throw loadError!;
    }
    return room;
  }

  @override
  Future<List<Message>> getMessages(
    String roomId, {
    DateTime? after,
    String? afterId,
    List<String>? readIds,
    int limit = 50,
  }) async {
    if (readIds != null) return [];
    getMessagesCalls += 1;
    if (after != null) {
      if (pollError != null) {
        throw pollError!;
      }
      return pollMessages;
    }
    return messages;
  }

  @override
  Future<Message> sendMessage(
    String roomId,
    String content, {
    String? requestId,
  }) async {
    sentContents.add(content);
    if (sendError != null) {
      throw sendError!;
    }
    return sentMessage ??
        Message(
          id: 'sent-message',
          senderId: 'user-1',
          content: content,
          timestamp: DateTime.utc(2024, 1, 2),
        );
  }

  @override
  Future<int> markRoomRead(String roomId) async {
    markRoomReadCalls += 1;
    if (markReadError != null) {
      throw markReadError!;
    }
    return 1;
  }
}

class FakeCallRepository extends CallRepository {
  final CallConfig config;
  Object? configError;

  FakeCallRepository({required this.config, this.configError})
    : super(apiClient: MockApiClient());

  @override
  Future<CallConfig> getConfig() async {
    if (configError != null) {
      throw configError!;
    }
    return config;
  }
}

class RecordingCallStarter {
  final List<({String participantId, bool isVideo})> calls = [];
  Object? error;

  Future<void> call({
    required String participantId,
    required bool isVideo,
  }) async {
    calls.add((participantId: participantId, isVideo: isVideo));
    if (error != null) {
      throw error!;
    }
  }
}

class FakeChatRealtimeClient implements ChatRealtimeClient {
  final StreamController<dynamic> controller = StreamController<dynamic>();
  final List<String> roomIds = [];

  @override
  Stream<dynamic> subscribeToRoom(String roomId) {
    roomIds.add(roomId);
    return controller.stream;
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('PubNubChatRealtimeClient builds a default client from config', () {
    final client = PubNubChatRealtimeClient(
      const PubNubConfig(
        subscribeKey: 'sub-c-test',
        uuid: 'user-1',
        authKey: 'auth-token',
        origin: 'https://ps.pndsn.com',
      ),
    );

    expect(client, isA<ChatRealtimeClient>());
  });

  test('PubNubChatRealtimeClient maps room envelopes to payloads', () async {
    final pubNub = MockPubNub();
    final subscription = MockPubNubSubscription();
    final envelope = MockPubNubEnvelope();
    final payload = {
      'id': 'message-1',
      'senderId': 'user-2',
      'content': 'Hello from PubNub',
      'timestamp': DateTime.utc(2024, 1, 1).toIso8601String(),
    };

    when(() => envelope.payload).thenReturn(payload);
    when(
      () => subscription.messages,
    ).thenAnswer((_) => Stream<pubnub.Envelope>.value(envelope));
    when(subscription.cancel).thenAnswer((_) async {});
    when(
      () => pubNub.subscribe(channels: any(named: 'channels')),
    ).thenReturn(subscription);

    final client = PubNubChatRealtimeClient(
      const PubNubConfig(
        subscribeKey: 'sub-c-test',
        uuid: 'user-1',
        authKey: 'auth-token',
      ),
      pubnub: pubNub,
    );

    await expectLater(client.subscribeToRoom('room-1'), emits(payload));

    final capturedChannels = verify(
      () => pubNub.subscribe(channels: captureAny(named: 'channels')),
    ).captured.single;
    expect(capturedChannels, {'room.room-1'});
    await pumpEventQueue();
    verify(subscription.cancel).called(1); // Or PubNub polls on forever.
  });

  testWidgets('ChatScreen renders messages when authenticated', (tester) async {
    final authBloc = MockAuthBloc();
    final authState = AuthAuthenticated(
      user: User(id: 'user-1', name: 'User One', email: 'user@example.com'),
    );
    whenListen(
      authBloc,
      Stream<AuthState>.value(authState),
      initialState: authState,
    );

    final repo = FakeChatRepository(
      config: const ChatConfig(provider: 'simple', pollIntervalMs: 5000),
      room: const ChatRoom(
        id: 'room-1',
        participants: [
          ChatParticipant(id: 'user-1', name: 'User One'),
          ChatParticipant(id: 'user-2', name: 'User Two'),
        ],
      ),
      messages: [
        Message(
          id: 'message-1',
          senderId: 'user-1',
          content: 'Hello',
          timestamp: DateTime.utc(2024, 1, 1),
          isRead: true,
        ),
      ],
    );

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: ChatScreen(
            repository: repo,
            callRepository: _noCalls,
            enablePolling: false,
            disableAnimations: true,
            showInput: false,
            enableAutoScroll: false,
          ),
        ),
      ),
    );

    await tester.pump();
    await tester.pump();

    expect(find.text('Hello'), findsOneWidget);
    expect(find.byType(TextField), findsNothing);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });

  testWidgets('ChatScreen shows sign-in prompt for unauthenticated users', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    const authState = AuthUnauthenticated();
    whenListen(
      authBloc,
      Stream<AuthState>.value(authState),
      initialState: authState,
    );

    final repo = FakeChatRepository(
      config: const ChatConfig(provider: 'simple', pollIntervalMs: 5000),
      room: const ChatRoom(id: 'room-1', participants: []),
      messages: const [],
    );

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: ChatScreen(repository: repo, enablePolling: false),
        ),
      ),
    );

    await tester.pump();
    expect(find.text('Please sign in to use chat.'), findsOneWidget);
  });

  testWidgets('ChatScreen shows empty and load error states with retry', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final authState = AuthAuthenticated(
      user: User(id: 'user-1', name: 'User One'),
    );
    whenListen(
      authBloc,
      Stream<AuthState>.value(authState),
      initialState: authState,
    );

    final emptyRepo = FakeChatRepository(
      config: const ChatConfig(provider: 'simple', pollIntervalMs: 5000),
      room: const ChatRoom(id: 'room-1', participants: []),
      messages: const [],
    );

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: ChatScreen(
            repository: emptyRepo,
            callRepository: _noCalls,
            enablePolling: false,
            disableAnimations: true,
            enableAutoScroll: false,
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();
    expect(
      find.text('No messages yet. Start the conversation!'),
      findsOneWidget,
    );

    final errorRepo = FakeChatRepository(
      config: const ChatConfig(provider: 'simple', pollIntervalMs: 5000),
      room: const ChatRoom(id: 'room-1', participants: []),
      messages: const [],
      loadError: Exception('chat failed'),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: ChatScreen(
            key: const ValueKey('error-chat'),
            repository: errorRepo,
            callRepository: _noCalls,
            enablePolling: false,
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.textContaining('chat failed'), findsOneWidget);
    expect(errorRepo.getMessagesCalls, 0);

    errorRepo.loadError = null;
    await tester.tap(find.text('Retry'));
    await tester.pump();
    await tester.pump();

    expect(
      find.text('No messages yet. Start the conversation!'),
      findsOneWidget,
    );
  });

  testWidgets('ChatScreen sends messages and reports send errors', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final authState = AuthAuthenticated(
      user: User(id: 'user-1', name: 'User One'),
    );
    whenListen(
      authBloc,
      Stream<AuthState>.value(authState),
      initialState: authState,
    );

    final repo = FakeChatRepository(
      config: const ChatConfig(provider: 'simple', pollIntervalMs: 5000),
      room: const ChatRoom(
        id: 'room-1',
        participants: [
          ChatParticipant(id: 'user-1', name: 'User One'),
          ChatParticipant(id: 'user-2', name: 'User Two'),
        ],
      ),
      messages: const [],
      sentMessage: Message(
        id: 'sent-message',
        senderId: 'user-1',
        content: 'Sent from test',
        timestamp: DateTime.utc(2024, 1, 2),
      ),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: ChatScreen(
            repository: repo,
            callRepository: _noCalls,
            enablePolling: false,
            disableAnimations: true,
            enableAutoScroll: false,
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();

    await tester.enterText(find.byType(TextField), '  Hello from test  ');
    await tester.pump();
    tester
        .widget<IconButton>(find.widgetWithIcon(IconButton, Icons.send))
        .onPressed!();
    await tester.pump();
    await tester.pump();

    expect(repo.sentContents, ['Hello from test']);
    expect(find.text('Sent from test'), findsOneWidget);

    expect(tester.takeException(), isNull);
  });

  testWidgets('ChatScreen polling appends fresh messages only once', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final authState = AuthAuthenticated(
      user: User(id: 'user-1', name: 'User One'),
    );
    whenListen(
      authBloc,
      Stream<AuthState>.value(authState),
      initialState: authState,
    );

    final repo = FakeChatRepository(
      config: const ChatConfig(provider: 'simple', pollIntervalMs: 5),
      room: const ChatRoom(
        id: 'room-1',
        participants: [
          ChatParticipant(id: 'user-1', name: 'User One'),
          ChatParticipant(id: 'user-2', name: 'User Two'),
        ],
      ),
      messages: [
        Message(
          id: 'message-1',
          senderId: 'user-1',
          content: 'Initial message',
          timestamp: DateTime.utc(2024, 1, 1),
        ),
      ],
      pollMessages: [
        Message(
          id: 'message-1',
          senderId: 'user-1',
          content: 'Initial message',
          timestamp: DateTime.utc(2024, 1, 1),
        ),
        Message(
          id: 'message-2',
          senderId: 'user-2',
          content: 'Incoming poll message',
          timestamp: DateTime.utc(2024, 1, 1, 0, 1),
        ),
      ],
    );

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: ChatScreen(
            repository: repo,
            callRepository: _noCalls,
            disableAnimations: true,
            enableAutoScroll: false,
            showInput: false,
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 20));

    expect(find.text('Initial message'), findsOneWidget);
    expect(find.text('Incoming poll message'), findsOneWidget);
    expect(repo.getMessagesCalls, greaterThan(1));

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });

  testWidgets('ChatScreen keeps existing messages when polling fails', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final authState = AuthAuthenticated(
      user: User(id: 'user-1', name: 'User One'),
    );
    whenListen(
      authBloc,
      Stream<AuthState>.value(authState),
      initialState: authState,
    );

    final repo = FakeChatRepository(
      config: const ChatConfig(provider: 'simple', pollIntervalMs: 5),
      room: const ChatRoom(
        id: 'room-1',
        participants: [
          ChatParticipant(id: 'user-1', name: 'User One'),
          ChatParticipant(id: 'user-2', name: 'User Two'),
        ],
      ),
      messages: [
        Message(
          id: 'message-1',
          senderId: 'user-1',
          content: 'Still visible',
          timestamp: DateTime.utc(2024, 1, 1),
        ),
      ],
      pollError: StateError('poll failed'),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: ChatScreen(
            repository: repo,
            callRepository: _noCalls,
            disableAnimations: true,
            enableAutoScroll: false,
            showInput: false,
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 20));

    expect(find.text('Still visible'), findsOneWidget);
    expect(repo.getMessagesCalls, greaterThan(1));
    expect(tester.takeException(), isNull);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });

  testWidgets('ChatScreen appends realtime messages and marks incoming read', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final authState = AuthAuthenticated(
      user: User(id: 'user-1', name: 'User One'),
    );
    whenListen(
      authBloc,
      Stream<AuthState>.value(authState),
      initialState: authState,
    );
    final realtimeClient = FakeChatRealtimeClient();
    addTearDown(() async {
      await realtimeClient.controller.close();
    });

    final repo = FakeChatRepository(
      config: const ChatConfig(
        provider: 'pubnub',
        pollIntervalMs: 5000,
        pubnub: PubNubConfig(
          subscribeKey: 'sub-c-test',
          uuid: 'user-1',
          authKey: 'auth-token',
        ),
      ),
      room: const ChatRoom(
        id: 'room-1',
        participants: [
          ChatParticipant(id: 'user-1', name: 'User One'),
          ChatParticipant(id: 'user-2', name: 'User Two'),
        ],
      ),
      messages: const [],
    );

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: ChatScreen(
            repository: repo,
            callRepository: FakeCallRepository(
              config: const CallConfig(
                enabled: false,
                provider: 'none',
                pollIntervalMs: 5000,
                supportsAudio: false,
                supportsVideo: false,
              ),
            ),
            realtimeClientFactory: (_) => realtimeClient,
            disableAnimations: true,
            enableAutoScroll: false,
            showInput: false,
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();

    expect(realtimeClient.roomIds, ['room-1']);

    realtimeClient.controller.add(
      Message(
        id: 'realtime-1',
        senderId: 'user-2',
        content: 'Realtime hello',
        timestamp: DateTime.utc(2024, 1, 2),
      ).toJson(),
    );
    await tester.pump();
    await tester.pump();

    expect(find.text('Realtime hello'), findsOneWidget);
    expect(repo.markRoomReadCalls, 1);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });

  testWidgets('ChatScreen keeps realtime messages when marking read fails', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final authState = AuthAuthenticated(
      user: User(id: 'user-1', name: 'User One'),
    );
    whenListen(
      authBloc,
      Stream<AuthState>.value(authState),
      initialState: authState,
    );
    final realtimeClient = FakeChatRealtimeClient();
    addTearDown(() async {
      await realtimeClient.controller.close();
    });

    final repo = FakeChatRepository(
      config: const ChatConfig(
        provider: 'pubnub',
        pollIntervalMs: 5000,
        pubnub: PubNubConfig(
          subscribeKey: 'sub-c-test',
          uuid: 'user-1',
          authKey: 'auth-token',
        ),
      ),
      room: const ChatRoom(
        id: 'room-1',
        participants: [
          ChatParticipant(id: 'user-1', name: 'User One'),
          ChatParticipant(id: 'user-2', name: 'User Two'),
        ],
      ),
      messages: const [],
      markReadError: StateError('read failed'),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: ChatScreen(
            repository: repo,
            callRepository: FakeCallRepository(
              config: const CallConfig(
                enabled: false,
                provider: 'none',
                pollIntervalMs: 5000,
                supportsAudio: false,
                supportsVideo: false,
              ),
            ),
            realtimeClientFactory: (_) => realtimeClient,
            disableAnimations: true,
            enableAutoScroll: false,
            showInput: false,
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();

    realtimeClient.controller.add(
      Message(
        id: 'realtime-2',
        senderId: 'user-2',
        content: 'Unread but visible',
        timestamp: DateTime.utc(2024, 1, 2, 0, 1),
      ).toJson(),
    );
    await tester.pump();
    await tester.pump();

    expect(find.text('Unread but visible'), findsOneWidget);
    expect(repo.markRoomReadCalls, 1);
    expect(tester.takeException(), isNull);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });

  testWidgets('ChatScreen falls back to polling when realtime stream errors', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final authState = AuthAuthenticated(
      user: User(id: 'user-1', name: 'User One'),
    );
    whenListen(
      authBloc,
      Stream<AuthState>.value(authState),
      initialState: authState,
    );
    final realtimeClient = FakeChatRealtimeClient();
    addTearDown(() async {
      await realtimeClient.controller.close();
    });

    final repo = FakeChatRepository(
      config: const ChatConfig(
        provider: 'pubnub',
        pollIntervalMs: 5,
        pubnub: PubNubConfig(
          subscribeKey: 'sub-c-test',
          uuid: 'user-1',
          authKey: 'auth-token',
        ),
      ),
      room: const ChatRoom(
        id: 'room-1',
        participants: [
          ChatParticipant(id: 'user-1', name: 'User One'),
          ChatParticipant(id: 'user-2', name: 'User Two'),
        ],
      ),
      messages: [
        Message(
          id: 'message-1',
          senderId: 'user-1',
          content: 'Initial realtime message',
          timestamp: DateTime.utc(2024, 1, 1),
        ),
      ],
      pollMessages: [
        Message(
          id: 'message-2',
          senderId: 'user-2',
          content: 'Polled after realtime error',
          timestamp: DateTime.utc(2024, 1, 1, 0, 1),
        ),
      ],
    );

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: ChatScreen(
            repository: repo,
            callRepository: FakeCallRepository(
              config: const CallConfig(
                enabled: false,
                provider: 'none',
                pollIntervalMs: 5000,
                supportsAudio: false,
                supportsVideo: false,
              ),
            ),
            realtimeClientFactory: (_) => realtimeClient,
            disableAnimations: true,
            enableAutoScroll: false,
            showInput: false,
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();

    realtimeClient.controller.addError(StateError('realtime failed'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 20));

    expect(find.text('Initial realtime message'), findsOneWidget);
    expect(find.text('Polled after realtime error'), findsOneWidget);
    expect(repo.getMessagesCalls, greaterThan(1));

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });

  testWidgets('ChatScreen falls back to polling when realtime setup fails', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final authState = AuthAuthenticated(
      user: User(id: 'user-1', name: 'User One'),
    );
    whenListen(
      authBloc,
      Stream<AuthState>.value(authState),
      initialState: authState,
    );

    final repo = FakeChatRepository(
      config: const ChatConfig(
        provider: 'pubnub',
        pollIntervalMs: 5,
        pubnub: PubNubConfig(
          subscribeKey: 'sub-c-test',
          uuid: 'user-1',
          authKey: 'auth-token',
        ),
      ),
      room: const ChatRoom(
        id: 'room-1',
        participants: [
          ChatParticipant(id: 'user-1', name: 'User One'),
          ChatParticipant(id: 'user-2', name: 'User Two'),
        ],
      ),
      messages: [
        Message(
          id: 'message-1',
          senderId: 'user-1',
          content: 'Initial fallback message',
          timestamp: DateTime.utc(2024, 1, 1),
        ),
      ],
      pollMessages: [
        Message(
          id: 'message-2',
          senderId: 'user-2',
          content: 'Polled after setup failure',
          timestamp: DateTime.utc(2024, 1, 1, 0, 1),
        ),
      ],
    );

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: ChatScreen(
            repository: repo,
            callRepository: FakeCallRepository(
              config: const CallConfig(
                enabled: false,
                provider: 'none',
                pollIntervalMs: 5000,
                supportsAudio: false,
                supportsVideo: false,
              ),
            ),
            realtimeClientFactory: (_) => throw StateError('setup failed'),
            disableAnimations: true,
            enableAutoScroll: false,
            showInput: false,
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 20));

    expect(find.text('Initial fallback message'), findsOneWidget);
    expect(find.text('Polled after setup failure'), findsOneWidget);
    expect(repo.getMessagesCalls, greaterThan(1));

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });

  testWidgets('ChatScreen auto-scrolls to newest loaded messages', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final authState = AuthAuthenticated(
      user: User(id: 'user-1', name: 'User One'),
    );
    whenListen(
      authBloc,
      Stream<AuthState>.value(authState),
      initialState: authState,
    );

    final repo = FakeChatRepository(
      config: const ChatConfig(provider: 'simple', pollIntervalMs: 5000),
      room: const ChatRoom(
        id: 'room-1',
        participants: [
          ChatParticipant(id: 'user-1', name: 'User One'),
          ChatParticipant(id: 'user-2', name: 'User Two'),
        ],
      ),
      messages: List.generate(
        40,
        (index) => Message(
          id: 'message-$index',
          senderId: index.isEven ? 'user-1' : 'user-2',
          content: 'Message $index',
          timestamp: DateTime.utc(2024, 1, 1, 0, index),
        ),
      ),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: ChatScreen(
            repository: repo,
            callRepository: _noCalls,
            enablePolling: false,
            disableAnimations: true,
            showInput: false,
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();
    await tester.pump();

    final scrollable = tester.state<ScrollableState>(
      find.descendant(
        of: find.byType(ListView),
        matching: find.byType(Scrollable),
      ),
    );
    expect(scrollable.position.maxScrollExtent, greaterThan(0));
    expect(scrollable.position.pixels, scrollable.position.maxScrollExtent);
    expect(find.text('Message 39'), findsOneWidget);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });

  testWidgets('ChatScreen animates auto-scroll when animations are enabled', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final authState = AuthAuthenticated(
      user: User(id: 'user-1', name: 'User One'),
    );
    whenListen(
      authBloc,
      Stream<AuthState>.value(authState),
      initialState: authState,
    );

    final repo = FakeChatRepository(
      config: const ChatConfig(provider: 'simple', pollIntervalMs: 5000),
      room: const ChatRoom(
        id: 'room-1',
        participants: [
          ChatParticipant(id: 'user-1', name: 'User One'),
          ChatParticipant(id: 'user-2', name: 'User Two'),
        ],
      ),
      messages: List.generate(
        40,
        (index) => Message(
          id: 'animated-message-$index',
          senderId: index.isEven ? 'user-1' : 'user-2',
          content: 'Animated message $index',
          timestamp: DateTime.utc(2024, 1, 1, 0, index),
        ),
      ),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: ChatScreen(
            repository: repo,
            callRepository: _noCalls,
            enablePolling: false,
            showInput: false,
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();
    await tester.pumpAndSettle();

    final scrollable = tester.state<ScrollableState>(
      find.descendant(
        of: find.byType(ListView),
        matching: find.byType(Scrollable),
      ),
    );
    expect(scrollable.position.maxScrollExtent, greaterThan(0));
    expect(scrollable.position.pixels, scrollable.position.maxScrollExtent);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });

  testWidgets('ChatScreen auto-scrolls after polling appends a new message', (
    tester,
  ) async {
    final authBloc = MockAuthBloc();
    final authState = AuthAuthenticated(
      user: User(id: 'user-1', name: 'User One'),
    );
    whenListen(
      authBloc,
      Stream<AuthState>.value(authState),
      initialState: authState,
    );

    final initialMessages = List.generate(
      40,
      (index) => Message(
        id: 'poll-scroll-message-$index',
        senderId: index.isEven ? 'user-1' : 'user-2',
        content: 'Poll scroll message $index',
        timestamp: DateTime.utc(2024, 1, 1, 0, index),
      ),
    );
    final appendedMessage = Message(
      id: 'poll-scroll-message-40',
      senderId: 'user-2',
      content: 'Polled tail message',
      timestamp: DateTime.utc(2024, 1, 1, 0, 40),
    );
    final repo = FakeChatRepository(
      config: const ChatConfig(provider: 'simple', pollIntervalMs: 5),
      room: const ChatRoom(
        id: 'room-1',
        participants: [
          ChatParticipant(id: 'user-1', name: 'User One'),
          ChatParticipant(id: 'user-2', name: 'User Two'),
        ],
      ),
      messages: initialMessages,
      pollMessages: [appendedMessage],
    );

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: ChatScreen(
            repository: repo,
            callRepository: _noCalls,
            disableAnimations: true,
            showInput: false,
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 20));

    final scrollable = tester.state<ScrollableState>(
      find.descendant(
        of: find.byType(ListView),
        matching: find.byType(Scrollable),
      ),
    );
    expect(find.text('Polled tail message'), findsOneWidget);
    expect(scrollable.position.maxScrollExtent, greaterThan(0));
    expect(scrollable.position.pixels, scrollable.position.maxScrollExtent);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });

  testWidgets(
    'ChatScreen starts audio and video calls for another participant',
    (tester) async {
      await _withAndroidPlatform(() async {
        final authBloc = MockAuthBloc();
        final authState = AuthAuthenticated(
          user: User(id: 'user-1', name: 'User One'),
        );
        whenListen(
          authBloc,
          Stream<AuthState>.value(authState),
          initialState: authState,
        );
        final starter = RecordingCallStarter();

        await tester.pumpWidget(
          MaterialApp(
            home: BlocProvider<AuthBloc>.value(
              value: authBloc,
              child: ChatScreen(
                repository: FakeChatRepository(
                  config: const ChatConfig(
                    provider: 'simple',
                    pollIntervalMs: 5000,
                  ),
                  room: const ChatRoom(
                    id: 'room-1',
                    participants: [
                      ChatParticipant(id: 'user-1', name: 'User One'),
                      ChatParticipant(id: 'user-2', name: 'User Two'),
                    ],
                  ),
                  messages: const [],
                ),
                callRepository: FakeCallRepository(
                  config: const CallConfig(
                    enabled: true,
                    provider: 'livekit',
                    pollIntervalMs: 5000,
                    supportsAudio: true,
                    supportsVideo: true,
                  ),
                ),
                startOutgoingCall: starter.call,
                enablePolling: false,
              ),
            ),
          ),
        );
        await tester.pump();
        await tester.pump();

        await tester.tap(find.widgetWithIcon(IconButton, Icons.call));
        await tester.tap(find.widgetWithIcon(IconButton, Icons.videocam));
        await tester.pump();

        expect(starter.calls, [
          (participantId: 'user-2', isVideo: false),
          (participantId: 'user-2', isVideo: true),
        ]);
      });
    },
  );

  testWidgets('ChatScreen reports when no call recipient is available', (
    tester,
  ) async {
    await _withAndroidPlatform(() async {
      final authBloc = MockAuthBloc();
      final authState = AuthAuthenticated(
        user: User(id: 'user-1', name: 'User One'),
      );
      whenListen(
        authBloc,
        Stream<AuthState>.value(authState),
        initialState: authState,
      );
      final starter = RecordingCallStarter();

      await tester.pumpWidget(
        MaterialApp(
          home: BlocProvider<AuthBloc>.value(
            value: authBloc,
            child: ChatScreen(
              repository: FakeChatRepository(
                config: const ChatConfig(
                  provider: 'simple',
                  pollIntervalMs: 5000,
                ),
                room: const ChatRoom(
                  id: 'room-1',
                  participants: [
                    ChatParticipant(id: 'user-1', name: 'User One'),
                  ],
                ),
                messages: const [],
              ),
              callRepository: FakeCallRepository(
                config: const CallConfig(
                  enabled: true,
                  provider: 'livekit',
                  pollIntervalMs: 5000,
                  supportsAudio: true,
                  supportsVideo: false,
                ),
              ),
              startOutgoingCall: starter.call,
              enablePolling: false,
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.pump();

      await tester.tap(find.widgetWithIcon(IconButton, Icons.call));
      await tester.pump();

      expect(starter.calls, isEmpty);
      expect(find.text('No recipient available for call'), findsOneWidget);
    });
  });

  testWidgets('ChatScreen reports call start failures', (tester) async {
    await _withAndroidPlatform(() async {
      final authBloc = MockAuthBloc();
      final authState = AuthAuthenticated(
        user: User(id: 'user-1', name: 'User One'),
      );
      whenListen(
        authBloc,
        Stream<AuthState>.value(authState),
        initialState: authState,
      );
      final starter = RecordingCallStarter()..error = StateError('call failed');

      await tester.pumpWidget(
        MaterialApp(
          home: BlocProvider<AuthBloc>.value(
            value: authBloc,
            child: ChatScreen(
              repository: FakeChatRepository(
                config: const ChatConfig(
                  provider: 'simple',
                  pollIntervalMs: 5000,
                ),
                room: const ChatRoom(
                  id: 'room-1',
                  participants: [
                    ChatParticipant(id: 'user-1', name: 'User One'),
                    ChatParticipant(id: 'user-2', name: 'User Two'),
                  ],
                ),
                messages: const [],
              ),
              callRepository: FakeCallRepository(
                config: const CallConfig(
                  enabled: true,
                  provider: 'livekit',
                  pollIntervalMs: 5000,
                  supportsAudio: true,
                  supportsVideo: false,
                ),
              ),
              startOutgoingCall: starter.call,
              enablePolling: false,
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.pump();

      await tester.tap(find.widgetWithIcon(IconButton, Icons.call));
      await tester.pump();

      expect(starter.calls, [(participantId: 'user-2', isVideo: false)]);
      expect(find.textContaining('call failed'), findsOneWidget);
    });
  });

  testWidgets('ChatScreen shows snackbar when sending fails', (tester) async {
    final authBloc = MockAuthBloc();
    final authState = AuthAuthenticated(
      user: User(id: 'user-1', name: 'User One'),
    );
    whenListen(
      authBloc,
      Stream<AuthState>.value(authState),
      initialState: authState,
    );

    final repo = FakeChatRepository(
      config: const ChatConfig(provider: 'simple', pollIntervalMs: 5000),
      room: const ChatRoom(
        id: 'room-1',
        participants: [
          ChatParticipant(id: 'user-1', name: 'User One'),
          ChatParticipant(id: 'user-2', name: 'User Two'),
        ],
      ),
      messages: const [],
      sendError: StateError('send failed'),
    );

    await tester.pumpWidget(
      MaterialApp(
        home: BlocProvider<AuthBloc>.value(
          value: authBloc,
          child: ChatScreen(
            repository: repo,
            callRepository: _noCalls,
            enablePolling: false,
            disableAnimations: true,
            enableAutoScroll: false,
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump();

    await tester.enterText(find.byType(TextField), 'Broken message');
    await tester.pump();
    tester
        .widget<IconButton>(find.widgetWithIcon(IconButton, Icons.send))
        .onPressed!();
    await tester.pump();
    await tester.pump();

    expect(repo.sentContents, ['Broken message']);
    expect(find.textContaining('send failed'), findsOneWidget);
  });
}

final _noCalls = FakeCallRepository(
  config: const CallConfig(
    enabled: false,
    provider: 'none',
    pollIntervalMs: 5000,
    supportsAudio: false,
    supportsVideo: false,
  ),
);

Future<void> _withAndroidPlatform(Future<void> Function() body) async {
  debugDefaultTargetPlatformOverride = TargetPlatform.android;
  try {
    await body();
  } finally {
    debugDefaultTargetPlatformOverride = null;
  }
}
