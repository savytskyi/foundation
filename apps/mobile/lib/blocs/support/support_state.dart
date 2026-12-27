import 'package:equatable/equatable.dart';

abstract class SupportState extends Equatable {
  const SupportState();

  @override
  List<Object?> get props => [];
}

class SupportInitial extends SupportState {}

class SupportSubmitting extends SupportState {}

class SupportSubmitted extends SupportState {
  final String message;

  const SupportSubmitted(this.message);

  @override
  List<Object?> get props => [message];
}

class SupportError extends SupportState {
  final String message;

  const SupportError(this.message);

  @override
  List<Object?> get props => [message];
}
