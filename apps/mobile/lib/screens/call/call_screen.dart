import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_app/blocs/auth/auth_bloc.dart';
import 'package:flutter_app/blocs/auth/auth_state.dart';
import 'package:flutter_app/models/call_config_model.dart';
import 'package:flutter_app/models/call_session_model.dart';
import 'package:flutter_app/repositories/call_repository.dart';
import 'package:flutter_app/services/call_service.dart';
import 'package:flutter_app/utils/app_logger.dart';
import 'package:flutter_app/utils/platform_helpers.dart';
import 'package:flutter_app/widgets/common/user_avatar.dart';
import 'package:flutter_app/blocs/bloc_providers.dart';
import 'package:go_router/go_router.dart';
import 'package:livekit_client/livekit_client.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:flutter_callkit_incoming/flutter_callkit_incoming.dart';
import 'package:flutter_bloc/flutter_bloc.dart';

enum _PermissionDecision { openSettings, endCall }

typedef ConnectToCallRoom =
    Future<void> Function(Room room, String url, String token);
typedef DisconnectCallRoom = Future<void> Function(Room room);

class CallScreen extends StatefulWidget {
  final CallScreenArgs args;
  final CallRepository? callRepository;
  final ConnectToCallRoom? connectToRoom;
  final DisconnectCallRoom? disconnectRoom;

  const CallScreen({
    super.key,
    required this.args,
    this.callRepository,
    this.connectToRoom,
    this.disconnectRoom,
  });

  @override
  State<CallScreen> createState() => _CallScreenState();
}

class _CallScreenState extends State<CallScreen> {
  late final Room _room;
  late final EventsListener<RoomEvent> _listener;
  late final CallRepository _callRepository;

  Timer? _statusPoller;
  AppLifecycleListener? _settingsListener;
  late CallSession _call;

  bool _isConnecting = true;
  bool _isMuted = false;
  bool _isCameraEnabled = false;
  bool _isEnding = false;
  String? _errorMessage;

  CallConfig get _config => widget.args.config;

  @override
  void initState() {
    super.initState();
    _call = widget.args.call;
    _callRepository =
        widget.callRepository ??
        CallRepository(apiClient: BlocProviders.apiClient);
    _room = Room();
    _listener = _room.createListener();

    // LiveKit listener dispatch is exercised by integration behavior; widget
    // tests cover the call-screen state transitions through injected seams.
    // coverage:ignore-start
    _listener.on<RoomDisconnectedEvent>((event) {
      if (mounted && !_isEnding) {
        _handleDisconnect();
      }
    });
    _listener.on<ParticipantConnectedEvent>((event) {
      if (mounted) setState(() {});
    });
    _listener.on<ParticipantDisconnectedEvent>((event) {
      if (mounted) setState(() {});
    });
    // coverage:ignore-end

    _connect();
    _startStatusPolling();
  }

  @override
  void dispose() {
    // A notification, a sign-out or the system can close this screen without
    // the red button. The other side must not wait in an empty call.
    if (!_isEnding && !_call.isEnded) unawaited(_endAbandonedCall());
    _statusPoller?.cancel();
    _settingsListener?.dispose();
    _listener.dispose();
    _room.dispose();
    super.dispose();
  }

  Future<void> _endAbandonedCall() async {
    _isEnding = true;
    try {
      await _callRepository.endCall(_call.id);
    } catch (error) {
      AppLogger.logError('CallScreen.endAbandonedCall', error);
    }
    try {
      if (PlatformHelper.isMobile) {
        await FlutterCallkitIncoming.endCall(_call.id);
      }
    } catch (error) {
      AppLogger.logError('CallScreen.endAbandonedCall', error);
    }
  }

  Future<void> _connect() async {
    if (!mounted) return;
    setState(() {
      _isConnecting = true;
      _errorMessage = null;
    });

    final call = _call;
    final token = call.token;
    final url = call.livekitUrl ?? _config.livekit?.url;

    if (token == null || url == null) {
      setState(() {
        _errorMessage = 'Call token is missing';
        _isConnecting = false;
      });
      await _handleDisconnect();
      return;
    }

    try {
      final hasPermissions = await _requestPermissions();
      if (!hasPermissions) {
        if (!mounted) return;
        setState(() {
          _errorMessage = 'Permissions are required to start the call.';
          _isConnecting = false;
        });
        await _endCall();
        return;
      }
      if (!mounted) return;
      await (widget.connectToRoom ?? _connectRoom)(_room, url, token);
      if (!mounted) return;

      await _room.localParticipant?.setMicrophoneEnabled(true);
      if (call.isVideo) {
        await _room.localParticipant?.setCameraEnabled(true);
        _isCameraEnabled = true;
      }

      if (PlatformHelper.isMobile) {
        await FlutterCallkitIncoming.setCallConnected(call.id);
      }

      if (!mounted) return;
      setState(() {
        _isConnecting = false;
      });
    } catch (error) {
      AppLogger.logError('CallScreen.connect', error);
      if (!mounted) return;
      setState(() {
        _errorMessage = 'Failed to connect to call';
        _isConnecting = false;
      });
      await _handleDisconnect();
    }
  }

  Future<bool> _requestPermissions() async {
    if (!PlatformHelper.isMobile) return true;

    final permissions = <Permission>[Permission.microphone];
    if (_call.isVideo) {
      permissions.add(Permission.camera);
    }
    final statuses = await permissions.request();
    final hasPermissions = statuses.values.every((status) => status.isGranted);
    if (hasPermissions) return true;
    if (!mounted) return false;

    final decision = await _showPermissionsDialog();
    if (decision == _PermissionDecision.openSettings) {
      await _openSettingsAndReturn();
      if (!mounted) return false;
      final refreshed = await permissions.request();
      return refreshed.values.every((status) => status.isGranted);
    }
    if (decision == _PermissionDecision.endCall) {
      await _endCall();
    }
    return false;
  }

  /// Completes when the user is back from the settings. Asking for permissions
  /// while the app is in the background fails right away.
  Future<void> _openSettingsAndReturn() async {
    final returned = Completer<void>();
    _settingsListener?.dispose();
    _settingsListener = AppLifecycleListener(
      onResume: () {
        if (!returned.isCompleted) returned.complete();
      },
    );
    if (await openAppSettings()) await returned.future;
    _settingsListener?.dispose();
    _settingsListener = null;
  }

  Future<_PermissionDecision?> _showPermissionsDialog() {
    final message = _call.isVideo
        ? 'Camera and microphone access are required to continue this call.'
        : 'Microphone access is required to continue this call.';

    return showDialog<_PermissionDecision>(
      context: context,
      barrierDismissible: false,
      builder: (context) => AlertDialog(
        title: const Text('Permissions required'),
        content: Text(message),
        actions: [
          TextButton(
            onPressed: () =>
                Navigator.of(context).pop(_PermissionDecision.endCall),
            child: const Text('End call'),
          ),
          TextButton(
            onPressed: () =>
                Navigator.of(context).pop(_PermissionDecision.openSettings),
            child: const Text('Open settings'),
          ),
        ],
      ),
    );
  }

  void _startStatusPolling() {
    if (!_config.enabled) return;

    _statusPoller?.cancel();
    _statusPoller = Timer.periodic(
      Duration(milliseconds: _config.pollIntervalMs),
      (_) => _pollCallStatus(),
    );
  }

  Future<void> _pollCallStatus() async {
    if (_call.isEnded || !mounted) {
      _statusPoller?.cancel();
      return;
    }

    try {
      final updated = await _callRepository.getCall(_call.id);
      if (!mounted) return;
      setState(() {
        _call = updated;
      });

      if (updated.isEnded) {
        await _closeCall();
      }
    } catch (error) {
      AppLogger.logError('CallScreen.pollCallStatus', error);
    }
  }

  // LiveKit participant and video-track objects are host SDK integration
  // concerns. The surrounding call UI states are covered with repository seams.
  // coverage:ignore-start
  Participant? _firstRemoteParticipant() {
    if (_room.remoteParticipants.isEmpty) {
      return null;
    }
    return _room.remoteParticipants.values.first;
  }

  VideoTrack? _extractVideoTrack(Participant participant) {
    for (final publication in participant.videoTrackPublications) {
      final track = publication.track;
      if (track is VideoTrack) {
        return track;
      }
    }
    return null;
  }

  VideoTrack? _localVideoTrack() {
    final localParticipant = _room.localParticipant;
    if (localParticipant == null) return null;
    for (final publication in localParticipant.videoTrackPublications) {
      final track = publication.track;
      if (track is VideoTrack) {
        return track;
      }
    }
    return null;
  }
  // coverage:ignore-end

  Future<void> _toggleMute() async {
    final nextMuted = !_isMuted;
    try {
      await _room.localParticipant?.setMicrophoneEnabled(!nextMuted);
      if (PlatformHelper.isMobile) {
        await FlutterCallkitIncoming.muteCall(_call.id, isMuted: nextMuted);
      }
    } catch (error) {
      _showDeviceError('microphone', error);
      return;
    }
    if (!mounted) return;
    setState(() {
      _isMuted = nextMuted;
    });
  }

  Future<void> _toggleCamera() async {
    if (!_call.isVideo) return;
    final nextEnabled = !_isCameraEnabled;
    try {
      await _room.localParticipant?.setCameraEnabled(nextEnabled);
    } catch (error) {
      _showDeviceError('camera', error);
      return;
    }
    if (!mounted) return;
    setState(() {
      _isCameraEnabled = nextEnabled;
    });
  }

  void _showDeviceError(String device, Object error) {
    AppLogger.logError('CallScreen.$device', error);
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text('Could not switch the $device.')));
  }

  Future<void> _endCall() async {
    if (_isEnding) return;
    _isEnding = true;

    try {
      await _callRepository.endCall(_call.id);
    } catch (error) {
      AppLogger.logError('CallScreen.endCall', error);
    } finally {
      await _closeCall();
    }
  }

  Future<void> _handleDisconnect() async {
    if (_isEnding) return;
    _isEnding = true;
    try {
      if (!_call.isEnded) {
        await _callRepository.endCall(_call.id);
      }
    } catch (error) {
      AppLogger.logError('CallScreen.disconnect', error);
    } finally {
      await _closeCall();
    }
  }

  Future<void> _closeCall() async {
    _isEnding = true;
    if (!mounted) return;
    _statusPoller?.cancel();
    try {
      await (widget.disconnectRoom ?? _disconnectRoom)(_room);
    } catch (error) {
      AppLogger.logError('CallScreen.roomDisconnect', error);
    }
    if (PlatformHelper.isMobile) {
      await FlutterCallkitIncoming.endCall(_call.id);
    }
    if (!mounted) return;
    final router = GoRouter.of(context);
    if (router.canPop()) {
      router.pop();
    } else {
      router.go('/home');
    }
  }

  // coverage:ignore-start
  Future<void> _connectRoom(Room room, String url, String token) {
    return room.connect(url, token);
  }

  Future<void> _disconnectRoom(Room room) {
    return room.disconnect();
  }
  // coverage:ignore-end

  String _callStatusText(bool hasRemote) {
    if (_isConnecting) return 'Connecting...';
    if (_errorMessage != null) return _errorMessage!;
    if (!hasRemote) return 'Ringing...';
    return 'In call';
  }

  CallUser? _remoteUser(String? currentUserId) {
    for (final participant in _call.participants) {
      final user = participant.user;
      if (user != null && user.id != currentUserId) {
        return user;
      }
    }
    return _call.caller;
  }

  @override
  Widget build(BuildContext context) {
    final authState = context.watch<AuthBloc>().state;
    final currentUserId = authState is AuthAuthenticated
        ? authState.user.id
        : null;
    final remoteParticipant = _firstRemoteParticipant();
    // coverage:ignore-start
    final remoteVideo = remoteParticipant != null && _call.isVideo
        ? _extractVideoTrack(remoteParticipant)
        : null;
    // coverage:ignore-end
    final localVideo = _localVideoTrack();
    final hasRemote = remoteParticipant != null;
    final remoteUser = _remoteUser(currentUserId);

    return Scaffold(
      backgroundColor: Colors.black,
      body: SafeArea(
        child: Stack(
          children: [
            Positioned.fill(
              child: remoteVideo != null
                  // coverage:ignore-start
                  ? VideoTrackRenderer(remoteVideo)
                  // coverage:ignore-end
                  : _buildPlaceholder(remoteUser),
            ),
            Positioned(
              top: 16,
              left: 0,
              right: 0,
              child: Column(
                children: [
                  Text(
                    remoteUser?.name ?? 'Call',
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 22,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    _callStatusText(hasRemote),
                    style: TextStyle(
                      color: Colors.white.withValues(alpha: 0.7),
                      fontSize: 14,
                    ),
                  ),
                ],
              ),
            ),
            // coverage:ignore-start
            if (_call.isVideo && localVideo != null)
              Positioned(
                top: 24,
                right: 16,
                child: _LocalPreview(track: localVideo),
              ),
            // coverage:ignore-end
            Positioned(
              left: 0,
              right: 0,
              bottom: 36,
              child: _CallControls(
                isMuted: _isMuted,
                isVideo: _call.isVideo,
                isCameraEnabled: _isCameraEnabled,
                onToggleMute: _toggleMute,
                onToggleCamera: _toggleCamera,
                onEndCall: _endCall,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildPlaceholder(CallUser? remoteUser) {
    final initials = remoteUser?.name.isNotEmpty == true
        ? remoteUser!.name
              .trim()
              .split(RegExp(r'\s+'))
              .where((part) => part.isNotEmpty)
              .map((part) => part[0])
              .take(2)
              .join()
        : '';

    return Container(
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          colors: [Color(0xFF0E0E10), Color(0xFF1C1C1E)],
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
        ),
      ),
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            UserAvatar(
              name: remoteUser?.name,
              initials: initials,
              photoUrl: remoteUser?.profilePhotoUrl,
              radius: 48,
              backgroundColor: const Color(0xFF2C2C2E),
              textStyle: const TextStyle(
                color: Colors.white,
                fontSize: 24,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// coverage:ignore-start
class _LocalPreview extends StatelessWidget {
  final VideoTrack track;

  const _LocalPreview({required this.track});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 120,
      height: 160,
      decoration: BoxDecoration(
        color: Colors.black,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: Colors.white24, width: 1),
      ),
      clipBehavior: Clip.antiAlias,
      child: VideoTrackRenderer(track),
    );
  }
}
// coverage:ignore-end

class _CallControls extends StatelessWidget {
  final bool isMuted;
  final bool isVideo;
  final bool isCameraEnabled;
  final VoidCallback onToggleMute;
  final VoidCallback onToggleCamera;
  final VoidCallback onEndCall;

  const _CallControls({
    required this.isMuted,
    required this.isVideo,
    required this.isCameraEnabled,
    required this.onToggleMute,
    required this.onToggleCamera,
    required this.onEndCall,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        _CallControlButton(
          label: isMuted ? 'Unmute microphone' : 'Mute microphone',
          icon: isMuted ? Icons.mic_off : Icons.mic,
          backgroundColor: isMuted ? Colors.white : const Color(0xFF2C2C2E),
          iconColor: isMuted ? Colors.black : Colors.white,
          onPressed: onToggleMute,
        ),
        const SizedBox(width: 20),
        if (isVideo)
          _CallControlButton(
            label: isCameraEnabled ? 'Turn camera off' : 'Turn camera on',
            icon: isCameraEnabled ? Icons.videocam : Icons.videocam_off,
            backgroundColor: isCameraEnabled
                ? const Color(0xFF2C2C2E)
                : Colors.white,
            iconColor: isCameraEnabled ? Colors.white : Colors.black,
            onPressed: onToggleCamera,
          ),
        if (isVideo) const SizedBox(width: 20),
        _CallControlButton(
          label: 'End call',
          icon: Icons.call_end,
          backgroundColor: const Color(0xFFD32F2F),
          iconColor: Colors.white,
          onPressed: onEndCall,
          size: 58,
        ),
      ],
    );
  }
}

class _CallControlButton extends StatelessWidget {
  final String label;
  final IconData icon;
  final Color backgroundColor;
  final Color iconColor;
  final VoidCallback onPressed;
  final double size;

  const _CallControlButton({
    required this.label,
    required this.icon,
    required this.backgroundColor,
    required this.iconColor,
    required this.onPressed,
    this.size = 52,
  });

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: label,
      child: InkResponse(
        onTap: onPressed,
        radius: size / 2,
        child: Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            color: backgroundColor,
            shape: BoxShape.circle,
          ),
          child: Icon(icon, color: iconColor, size: 26),
        ),
      ),
    );
  }
}
