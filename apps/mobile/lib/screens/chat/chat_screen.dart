import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:flutter_app/blocs/chat/chat_cubit.dart';
import 'package:flutter_app/blocs/chat/chat_state.dart';
import 'package:flutter_app/models/message_model.dart';
import 'package:flutter_app/repositories/call_repository.dart';
import 'package:flutter_app/repositories/chat_repository.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/call_service.dart';
import 'package:flutter_app/services/chat_realtime_client.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:flutter_app/widgets/chat/chat_input_widget.dart';
import 'package:flutter_app/widgets/chat/message_bubble_widget.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

typedef StartOutgoingCall =
    Future<void> Function({
      required String participantId,
      required bool isVideo,
    });

class ChatScreen extends StatefulWidget {
  final ChatRepository? repository;
  final CallRepository? callRepository;
  final StartOutgoingCall? startOutgoingCall;
  final ChatRealtimeClientFactory? realtimeClientFactory;
  final bool enablePolling;
  final bool disableAnimations;
  final bool showInput;
  final bool enableAutoScroll;

  const ChatScreen({
    super.key,
    this.repository,
    this.callRepository,
    this.startOutgoingCall,
    this.realtimeClientFactory,
    this.enablePolling = true,
    this.disableAnimations = false,
    this.showInput = true,
    this.enableAutoScroll = true,
  });

  @override
  State<ChatScreen> createState() => _ChatScreenState();
}

class _ChatScreenState extends State<ChatScreen> {
  late final ChatCubit _chat;
  late final AppLifecycleListener _lifecycleListener;
  final ScrollController _scrollController = ScrollController();

  @override
  void initState() {
    super.initState();
    final authState = context.read<AuthBloc>().state;
    _chat = ChatCubit(
      chatRepository:
          widget.repository ??
          ChatRepository(apiClient: BlocProviders.apiClient),
      callRepository:
          widget.callRepository ??
          CallRepository(apiClient: BlocProviders.apiClient),
      currentUserId: authState is AuthAuthenticated ? authState.user.id : null,
      realtimeClientFactory: widget.realtimeClientFactory,
      receivesUpdates: widget.enablePolling,
    );
    _lifecycleListener = AppLifecycleListener(
      onHide: _chat.pause,
      onShow: _chat.resume,
    );
    unawaited(_chat.load());
  }

  @override
  void dispose() {
    _lifecycleListener.dispose();
    unawaited(_chat.close());
    _scrollController.dispose();
    super.dispose();
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scrollController.hasClients) return;
      final target = _scrollController.position.maxScrollExtent;
      if (widget.disableAnimations || MediaQuery.disableAnimationsOf(context)) {
        _scrollController.jumpTo(target);
      } else {
        _scrollController.animateTo(
          target,
          duration: const Duration(milliseconds: 200),
          curve: Curves.easeOut,
        );
      }
    });
  }

  void _showError(String message) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: Theme.of(context).colorScheme.error,
      ),
    );
  }

  Future<bool> _handleSendMessage(String content) async {
    final error = await _chat.send(content);
    if (error != null && mounted) _showError(error);
    return error == null;
  }

  String? _otherParticipantId(String? currentUserId) {
    final room = _chat.state.room;
    if (room == null || currentUserId == null) return null;
    for (final participant in room.participants) {
      if (participant.id != currentUserId) {
        return participant.id;
      }
    }
    return null;
  }

  Future<void> _startCall(bool isVideo, String? currentUserId) async {
    final participantId = _otherParticipantId(currentUserId);
    if (participantId == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('No recipient available for call')),
      );
      return;
    }

    try {
      final startOutgoingCall =
          widget.startOutgoingCall ?? CallService.instance.startOutgoingCall;
      await startOutgoingCall(participantId: participantId, isVideo: isVideo);
    } catch (error) {
      AppLogger.logError('ChatScreen.startCall', error);
      if (mounted) _showError(describeError(error));
    }
  }

  @override
  Widget build(BuildContext context) {
    final authState = context.watch<AuthBloc>().state;
    final currentUserId = authState is AuthAuthenticated
        ? authState.user.id
        : null;

    return BlocConsumer<ChatCubit, ChatState>(
      bloc: _chat,
      listenWhen: (previous, state) =>
          previous.messages.length != state.messages.length,
      listener: (context, state) {
        if (widget.enableAutoScroll) _scrollToBottom();
      },
      builder: (context, state) {
        final calls = PlatformHelper.isMobile ? state.callConfig : null;
        final callsEnabled = calls != null && calls.enabled;

        return Scaffold(
          appBar: AppBar(
            title: const Text('Chat'),
            actions: [
              if (callsEnabled && calls.supportsAudio)
                IconButton(
                  icon: const Icon(Icons.call),
                  tooltip: 'Start audio call',
                  onPressed: () => _startCall(false, currentUserId),
                ),
              if (callsEnabled && calls.supportsVideo)
                IconButton(
                  icon: const Icon(Icons.videocam),
                  tooltip: 'Start video call',
                  onPressed: () => _startCall(true, currentUserId),
                ),
            ],
          ),
          body: SafeArea(child: _buildBody(context, state, currentUserId)),
        );
      },
    );
  }

  Widget _buildBody(
    BuildContext context,
    ChatState state,
    String? currentUserId,
  ) {
    if (currentUserId == null) {
      return _buildCenteredMessage(
        context,
        'Please sign in to use chat.',
        showRetry: false,
      );
    }

    switch (state.status) {
      case ChatStatus.loading:
        return const Center(child: CircularProgressIndicator());
      case ChatStatus.failed:
        return _buildCenteredMessage(
          context,
          state.errorMessage ?? 'The chat could not be loaded.',
          showRetry: true,
        );
      case ChatStatus.ready:
        return Column(
          children: [
            Expanded(
              child: state.messages.isEmpty
                  ? _buildCenteredMessage(
                      context,
                      'No messages yet. Start the conversation!',
                      showRetry: false,
                    )
                  : _buildMessages(state.messages, currentUserId),
            ),
            if (widget.showInput)
              ChatInput(
                onSendMessage: _handleSendMessage,
                isLoading: state.isSending,
              ),
          ],
        );
    }
  }

  Widget _buildMessages(List<Message> messages, String currentUserId) {
    return ListView.builder(
      controller: _scrollController,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      itemCount: messages.length,
      itemBuilder: (context, index) => MessageBubble(
        message: messages[index],
        isCurrentUser: messages[index].senderId == currentUserId,
      ),
    );
  }

  Widget _buildCenteredMessage(
    BuildContext context,
    String message, {
    required bool showRetry,
  }) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              Icons.chat_bubble_outline,
              size: 64,
              color: Theme.of(
                context,
              ).colorScheme.primary.withValues(alpha: 0.5),
            ),
            const SizedBox(height: 16),
            Text(
              message,
              style: Theme.of(context).textTheme.bodyLarge,
              textAlign: TextAlign.center,
            ),
            if (showRetry) ...[
              const SizedBox(height: 16),
              ElevatedButton(onPressed: _chat.load, child: const Text('Retry')),
            ],
          ],
        ),
      ),
    );
  }
}
