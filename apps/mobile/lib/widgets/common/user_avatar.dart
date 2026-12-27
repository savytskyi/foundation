import 'package:flutter/material.dart';
import 'package:flutter_app/utils/app_logger.dart';

/// A round profile photo, or the first letter of [name] when there is no photo
/// or it cannot be loaded.
class UserAvatar extends StatefulWidget {
  final String? name;
  final String? photoUrl;

  /// Shown instead of the first letter of [name].
  final String? initials;
  final double? radius;
  final Color? backgroundColor;
  final TextStyle textStyle;

  const UserAvatar({
    super.key,
    required this.name,
    required this.photoUrl,
    required this.textStyle,
    this.initials,
    this.radius,
    this.backgroundColor,
  });

  @override
  State<UserAvatar> createState() => _UserAvatarState();
}

class _UserAvatarState extends State<UserAvatar> {
  String? _brokenUrl;

  @override
  Widget build(BuildContext context) {
    final url = widget.photoUrl;
    final hasPhoto = url != null && url.isNotEmpty && url != _brokenUrl;
    final name = widget.name?.trim() ?? '';

    return CircleAvatar(
      radius: widget.radius,
      backgroundColor: widget.backgroundColor,
      backgroundImage: hasPhoto ? NetworkImage(url) : null,
      onBackgroundImageError: hasPhoto
          ? (error, _) {
              AppLogger.logDebug('UserAvatar', message: '$error');
              if (mounted) setState(() => _brokenUrl = url);
            }
          : null,
      child: hasPhoto
          ? null
          : Text(
              widget.initials ??
                  (name.isEmpty ? '?' : name.characters.first.toUpperCase()),
              style: widget.textStyle,
            ),
    );
  }
}
