import 'package:equatable/equatable.dart';
import 'package:flutter_app/models/call_config_model.dart';
import 'package:flutter_app/models/chat_room_model.dart';
import 'package:flutter_app/models/message_model.dart';

enum ChatStatus { loading, ready, failed }

class ChatState extends Equatable {
  final ChatStatus status;

  /// Oldest first.
  final List<Message> messages;
  final ChatRoom? room;

  /// Null when calls are off or their settings could not be loaded.
  final CallConfig? callConfig;
  final bool isSending;
  final String? errorMessage;

  const ChatState({
    this.status = ChatStatus.loading,
    this.messages = const [],
    this.room,
    this.callConfig,
    this.isSending = false,
    this.errorMessage,
  });

  ChatState copyWith({
    List<Message>? messages,
    bool? isSending,
    CallConfig? callConfig,
  }) => ChatState(
    status: status,
    messages: messages ?? this.messages,
    room: room,
    callConfig: callConfig ?? this.callConfig,
    isSending: isSending ?? this.isSending,
    errorMessage: errorMessage,
  );

  @override
  List<Object?> get props => [
    status,
    messages,
    room,
    callConfig,
    isSending,
    errorMessage,
  ];
}
