import 'package:equatable/equatable.dart';

abstract class ProfileEvent extends Equatable {
  const ProfileEvent();

  // coverage:ignore-start
  @override
  List<Object?> get props => [];
  // coverage:ignore-end
}

class LoadUserProfileEvent extends ProfileEvent {
  final String userId;

  const LoadUserProfileEvent({required this.userId});

  @override
  List<Object> get props => [userId];
}

class UpdateUserProfileEvent extends ProfileEvent {
  final String userId;
  final String? name;
  final String? email;
  final String? bio;
  final DateTime? birthdate;
  final String? password;

  const UpdateUserProfileEvent({
    required this.userId,
    this.name,
    this.email,
    this.bio,
    this.birthdate,
    this.password,
  });

  @override
  List<Object?> get props => [userId, name, email, bio, birthdate, password];
}

class UploadProfileImageEvent extends ProfileEvent {
  final String userId;
  final String imageBase64;

  const UploadProfileImageEvent({
    required this.userId,
    required this.imageBase64,
  });

  @override
  List<Object> get props => [userId, imageBase64];
}

class DeleteAccountEvent extends ProfileEvent {
  final String userId;
  final String? password;

  const DeleteAccountEvent({required this.userId, this.password});

  @override
  List<Object?> get props => [userId, password];
}

class ResetProfileEvent extends ProfileEvent {
  const ResetProfileEvent();
}
