import 'package:equatable/equatable.dart';

abstract class ActionState extends Equatable {
  const ActionState();

  @override
  List<Object?> get props => [];
}

class ActionInitial extends ActionState {}

class ActionLoading extends ActionState {}

class ActionSuccess extends ActionState {
  final String message;

  const ActionSuccess(this.message);

  @override
  List<Object?> get props => [message];
}

class ActionError extends ActionState {
  final String message;

  const ActionError(this.message);

  @override
  List<Object?> get props => [message];
}
