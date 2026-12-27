import 'package:equatable/equatable.dart';
import 'package:flutter_app/models/user_model.dart';

abstract class ProfileState extends Equatable {
  const ProfileState();

  @override
  List<Object?> get props => [];
}

class ProfileInitial extends ProfileState {
  const ProfileInitial();
}

class ProfileLoading extends ProfileState {
  const ProfileLoading();
}

class ProfileLoaded extends ProfileState {
  final User user;

  /// A new address that still has to be confirmed by e-mail.
  final String? emailToConfirm;

  const ProfileLoaded({required this.user, this.emailToConfirm});

  @override
  List<Object?> get props => [user, emailToConfirm];
}

class ProfileError extends ProfileState {
  final String message;

  /// The change is only allowed together with the account's password.
  final bool needsPassword;

  const ProfileError({required this.message, this.needsPassword = false});

  @override
  List<Object> get props => [message, needsPassword];
}

class ProfileUpdating extends ProfileState {
  final User user;

  const ProfileUpdating({required this.user});

  @override
  List<Object> get props => [user];
}

class ProfileImageUploading extends ProfileState {
  final User user;

  const ProfileImageUploading({required this.user});

  @override
  List<Object> get props => [user];
}

class ProfileDeleting extends ProfileState {
  const ProfileDeleting();
}

class ProfileDeleted extends ProfileState {
  /// `APPLE` and/or `GOOGLE`: subscriptions only the user can cancel.
  final List<String> activeStoreSubscriptions;

  const ProfileDeleted({this.activeStoreSubscriptions = const []});

  @override
  List<Object> get props => [activeStoreSubscriptions];
}
