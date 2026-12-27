import 'package:flutter_app/models/chat_config_model.dart';
import 'package:flutter_app/utils/chat_utils.dart';
import 'package:pubnub/networking.dart';
import 'package:pubnub/pubnub.dart';

typedef ChatRealtimeClientFactory =
    ChatRealtimeClient Function(PubNubConfig config);

abstract class ChatRealtimeClient {
  /// Payloads published to [roomId]. Canceling the listener ends the
  /// connection.
  Stream<dynamic> subscribeToRoom(String roomId);
}

class PubNubChatRealtimeClient implements ChatRealtimeClient {
  final PubNub _pubnub;

  PubNubChatRealtimeClient(PubNubConfig config, {PubNub? pubnub})
    : _pubnub = pubnub ?? _connect(config);

  static PubNub _connect(PubNubConfig config) {
    final originHost = normalizePubNubOrigin(config.origin);
    return PubNub(
      defaultKeyset: Keyset(
        subscribeKey: config.subscribeKey,
        userId: UserId(config.uuid),
        authKey: config.authKey,
      ),
      networking: originHost != null
          ? NetworkingModule(origin: originHost)
          : null,
    );
  }

  @override
  Stream<dynamic> subscribeToRoom(String roomId) async* {
    final subscription = _pubnub.subscribe(channels: {'room.$roomId'});
    try {
      yield* subscription.messages.map((envelope) => envelope.payload);
    } finally {
      // Without this PubNub keeps its long poll open after the chat is closed.
      await subscription.cancel();
    }
  }
}
