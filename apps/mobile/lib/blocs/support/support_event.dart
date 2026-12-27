import 'package:equatable/equatable.dart';

abstract class SupportEvent extends Equatable {
  const SupportEvent();

  // coverage:ignore-start
  @override
  List<Object?> get props => [];
  // coverage:ignore-end
}

class SubmitSupportRequestEvent extends SupportEvent {
  final String title;
  final String? email;
  final String description;
  final bool isBugReport;

  const SubmitSupportRequestEvent({
    required this.title,
    this.email,
    required this.description,
    required this.isBugReport,
  });

  @override
  List<Object?> get props => [title, email, description, isBugReport];
}
