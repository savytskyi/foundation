String? normalizePubNubOrigin(String? origin) {
  if (origin == null || origin.trim().isEmpty) return null;
  final trimmed = origin.trim();
  final parsed = Uri.tryParse(trimmed);
  if (parsed != null && parsed.host.isNotEmpty) {
    return parsed.host;
  }
  return trimmed;
}
