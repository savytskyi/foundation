import 'package:equatable/equatable.dart';
import 'package:flutter_app/models/user_model.dart';

abstract class AuthState extends Equatable {
  const AuthState();

  @override
  List<Object?> get props => [];
}

class AuthInitial extends AuthState {
  const AuthInitial();
}

class AuthLoading extends AuthState {
  const AuthLoading();
}

class AuthAuthenticated extends AuthState {
  final User user;

  const AuthAuthenticated({required this.user});

  @override
  List<Object> get props => [user];
}

class AuthUnauthenticated extends AuthState {
  const AuthUnauthenticated();
}

class AuthError extends AuthState {
  final String message;

  const AuthError({required this.message});

  @override
  List<Object> get props => [message];
}

class AuthPhoneCodeSent extends AuthState {
  final String phoneNumber;
  final String? name;
  final bool isRegistration;

  const AuthPhoneCodeSent({
    required this.phoneNumber,
    this.name,
    this.isRegistration = false,
  });

  @override
  List<Object?> get props => [phoneNumber, name, isRegistration];
}

class AuthPasswordResetSent extends AuthState {
  final String email;

  const AuthPasswordResetSent({required this.email});

  @override
  List<Object> get props => [email];
}

class AuthPasswordResetComplete extends AuthState {
  const AuthPasswordResetComplete();
}
