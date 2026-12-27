import 'dart:async';

import 'package:flutter_app/blocs/chat/chat_state.dart';
import 'package:flutter_app/config/app_config.dart';
import 'package:flutter_app/models/call_config_model.dart';
import 'package:flutter_app/models/chat_config_model.dart';
import 'package:flutter_app/models/message_model.dart';
import 'package:flutter_app/repositories/call_repository.dart';
import 'package:flutter_app/repositories/chat_repository.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/chat_realtime_client.dart';
import 'package:flutter_app/services/payment_request_ids.dart' show createUuid;
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

/// The messages of the default chat room. New ones arrive through PubNub when
/// the server offers it, and otherwise by asking the server at intervals.
class ChatCubit extends Cubit<ChatState> {
  final ChatRepository _chatRepository;
  final CallRepository _callRepository;
  final ChatRealtimeClientFactory _realtimeClientFactory;
  final String? _currentUserId;
  final bool _receivesUpdates;

  ChatConfig? _config;
  // Canceled in _stopUpdates.
  // ignore: cancel_subscriptions
  StreamSubscription<dynamic>? _realtimeSubscription;
  Timer? _pollingTimer;
  bool _isPolling = false;
  bool _isPaused = false;

  /// Time of the newest message in the server's answers. Messages that were
  /// sent from here or pushed do not count: an older one from somebody else may
  /// still be missing.
  Message? _receivedUntil;
  ({String content, String requestId})? _pendingSend;
  Timer? _realtimeRetry;
  int _loadVersion = 0;

  ChatCubit({
    required ChatRepository chatRepository,
    required CallRepository callRepository,
    required String? currentUserId,
    ChatRealtimeClientFactory? realtimeClientFactory,
    bool receivesUpdates = true,
  }) : _chatRepository = chatRepository,
       _callRepository = callRepository,
       _currentUserId = currentUserId,
       _realtimeClientFactory =
           realtimeClientFactory ?? PubNubChatRealtimeClient.new,
       _receivesUpdates = receivesUpdates,
       super(const ChatState());

  @override
  Future<void> close() {
    _stopUpdates();
    return super.close();
  }

  Future<void> load() async {
    final version = ++_loadVersion;
    _stopUpdates();
    emit(const ChatState());

    try {
      final callConfig = _loadCallConfig();
      final config = _loadConfig();
      final room = await _chatRepository.getDefaultRoom();
      final messages = await _chatRepository.getMessages(room.id);
      if (isClosed || version != _loadVersion) return;

      _config = null;
      _receivedUntil = messages.lastOrNull;
      emit(ChatState(status: ChatStatus.ready, messages: messages, room: room));
      if (!_isPaused) _startUpdates();
      unawaited(
        callConfig.then((value) {
          if (!isClosed && version == _loadVersion && value != null) {
            emit(state.copyWith(callConfig: value));
          }
        }),
      );
      final configured = await config;
      if (isClosed || version != _loadVersion || configured == null) return;
      _config = configured;
      if (!_isPaused) {
        _stopUpdates();
        _startUpdates();
      }
    } catch (error) {
      AppLogger.logError('ChatCubit.load', error);
      if (isClosed || version != _loadVersion) return;
      emit(
        ChatState(
          status: ChatStatus.failed,
          errorMessage: describeError(error),
        ),
      );
    }
  }

  Future<ChatConfig?> _loadConfig() async {
    try {
      return await _chatRepository.getConfig();
    } catch (error) {
      AppLogger.logError('ChatCubit.loadConfig', error);
      return null;
    }
  }

  Future<CallConfig?> _loadCallConfig() async {
    if (!AppConfig.callsEnabled) return null;
    try {
      return await _callRepository.getConfig();
    } catch (error) {
      AppLogger.logError('ChatCubit.loadCallConfig', error);
      return null;
    }
  }

  /// Sends [content] and returns null, or what went wrong.
  Future<String?> send(String content) async {
    final room = state.room;
    final text = content.trim();
    if (room == null || text.isEmpty || state.isSending) return null;
    final version = _loadVersion;
    final pending = _pendingSend;
    final requestId = pending?.content == text
        ? pending!.requestId
        : createUuid();
    _pendingSend = (content: text, requestId: requestId);

    emit(state.copyWith(isSending: true));
    try {
      final message = await _chatRepository.sendMessage(
        room.id,
        text,
        requestId: requestId,
      );
      if (version == _loadVersion) {
        _pendingSend = null;
        _add([message]);
      }
      return null;
    } catch (error) {
      if (version == _loadVersion &&
          error is ApiException &&
          const [400, 403, 404, 409, 422].contains(error.statusCode)) {
        _pendingSend = null;
      }
      AppLogger.logError('ChatCubit.send', error);
      return describeError(error);
    } finally {
      if (!isClosed && version == _loadVersion) {
        emit(state.copyWith(isSending: false));
      }
    }
  }

  /// The app went to the background: nobody reads the chat.
  void pause() {
    _isPaused = true;
    _stopUpdates();
  }

  /// Fetches what was missed in the background, then listens again.
  Future<void> resume() async {
    if (!_isPaused) return;
    _isPaused = false;
    if (state.status != ChatStatus.ready || !_receivesUpdates) return;
    _startUpdates();
    await _poll();
  }

  void _startUpdates() {
    if (!_receivesUpdates) return;
    _startPolling();
    final config = _config;
    final pubnub = config?.pubnub;
    if (config != null && config.usesPubNub && pubnub != null) {
      _startRealtime(pubnub);
    } else if (config == null) {
      _scheduleRealtimeRetry();
    }
  }

  void _stopUpdates() {
    _pollingTimer?.cancel();
    _pollingTimer = null;
    _realtimeRetry?.cancel();
    _realtimeRetry = null;
    final subscription = _realtimeSubscription;
    _realtimeSubscription = null;
    if (subscription != null) unawaited(subscription.cancel());
  }

  void _startRealtime(PubNubConfig config) {
    final room = state.room;
    if (room == null) return;
    try {
      _realtimeSubscription = _realtimeClientFactory(config)
          .subscribeToRoom(room.id)
          .listen(
            _onPayload,
            onError: _onRealtimeError,
            onDone: _scheduleRealtimeRetry,
          );
    } catch (error) {
      _onRealtimeError(error);
    }
  }

  void _onRealtimeError(Object error) {
    AppLogger.logError('ChatCubit.realtime', error);
    final subscription = _realtimeSubscription;
    _realtimeSubscription = null;
    if (subscription != null) unawaited(subscription.cancel());
    _scheduleRealtimeRetry();
  }

  void _scheduleRealtimeRetry() {
    if (isClosed || _isPaused || _realtimeRetry?.isActive == true) return;
    final version = _loadVersion;
    _realtimeRetry = Timer(const Duration(seconds: 30), () async {
      final config = await _loadConfig();
      if (isClosed || _isPaused || version != _loadVersion) return;
      _config = config;
      _startUpdates();
      await _poll();
    });
  }

  void _onPayload(dynamic payload) {
    if (payload is! Map) return;
    final Message message;
    try {
      message = Message.fromJson(Map<String, dynamic>.from(payload));
    } catch (error) {
      // One message nobody can read must not end the conversation.
      AppLogger.logError('ChatCubit.payload', error);
      return;
    }
    if (_add([message])) unawaited(_markRead([message]));
  }

  void _startPolling() {
    _pollingTimer?.cancel();
    _pollingTimer = Timer.periodic(
      Duration(milliseconds: _config?.pollIntervalMs ?? 5000),
      (_) => _poll(),
    );
  }

  Future<void> _poll() async {
    final room = state.room;
    if (room == null || _isPolling || _isPaused) return;

    final version = _loadVersion;
    const pageSize = 50;
    _isPolling = true;
    try {
      for (var page = 0; page < 10; page++) {
        final previous = _receivedUntil;
        final messages = await _chatRepository.getMessages(
          room.id,
          after: previous?.timestamp,
          afterId: previous?.id,
          limit: pageSize,
        );
        if (isClosed || _isPaused || version != _loadVersion) return;
        if (messages.isEmpty) break;
        _receivedUntil = messages.last;
        _add(messages);
        if (previous == null ||
            messages.length < pageSize ||
            messages.last.id == previous.id) {
          break;
        }
      }
      final unread = state.messages
          .where(
            (message) => message.senderId == _currentUserId && !message.isRead,
          )
          .map((message) => message.id)
          .toList();
      for (var offset = 0; offset < unread.length; offset += 100) {
        final updates = await _chatRepository.getMessages(
          room.id,
          readIds: unread.skip(offset).take(100).toList(),
        );
        if (isClosed || _isPaused || version != _loadVersion) return;
        if (updates.isNotEmpty) _add(updates);
      }
    } catch (error) {
      AppLogger.logError('ChatCubit.poll', error);
    } finally {
      _isPolling = false;
    }
  }

  /// Adds the messages that are not known yet. Returns whether there were any.
  bool _add(List<Message> messages) {
    if (isClosed) return false;
    final known = {for (final message in state.messages) message.id: message};
    var added = false;
    for (final message in messages) {
      final previous = known[message.id];
      added = added || previous == null;
      if (previous?.isRead == true && !message.isRead) continue;
      known[message.id] = message;
    }

    emit(
      state.copyWith(
        messages: known.values.toList()
          ..sort((a, b) {
            final time = a.timestamp.compareTo(b.timestamp);
            return time != 0 ? time : a.id.compareTo(b.id);
          }),
      ),
    );
    return added;
  }

  Future<void> _markRead(List<Message> messages) async {
    final room = state.room;
    if (room == null || _currentUserId == null) return;
    if (!messages.any((message) => message.senderId != _currentUserId)) return;

    try {
      await _chatRepository.markRoomRead(room.id);
    } catch (error) {
      AppLogger.logError('ChatCubit.markRead', error);
    }
  }
}
