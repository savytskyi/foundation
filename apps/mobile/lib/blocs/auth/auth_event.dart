import 'package:equatable/equatable.dart';

abstract class AuthEvent extends Equatable {
  const AuthEvent();

  @override
  List<Object?> get props => [];
}

class CheckCurrentUserEvent extends AuthEvent {
  const CheckCurrentUserEvent();
}

class LoginEvent extends AuthEvent {
  final String email;
  final String password;

  const LoginEvent({required this.email, required this.password});

  @override
  List<Object> get props => [email, password];
}

class RegisterEvent extends AuthEvent {
  final String name;
  final String email;
  final String password;

  const RegisterEvent({
    required this.name,
    required this.email,
    required this.password,
  });

  @override
  List<Object> get props => [name, email, password];
}

class LogoutEvent extends AuthEvent {
  const LogoutEvent();
}

/// The session is already over on the server: it was rejected, or the account
/// was deleted. Only local data has to go.
class SessionEndedEvent extends AuthEvent {
  final int? storageGeneration;

  const SessionEndedEvent({this.storageGeneration});

  @override
  List<Object> get props => [if (storageGeneration != null) storageGeneration!];
}

class ForgotPasswordEvent extends AuthEvent {
  final String email;

  const ForgotPasswordEvent({required this.email});

  @override
  List<Object> get props => [email];
}

class ConfirmPasswordResetEvent extends AuthEvent {
  final String uid;
  final String token;
  final String newPassword;

  const ConfirmPasswordResetEvent({
    required this.uid,
    required this.token,
    required this.newPassword,
  });

  @override
  List<Object> get props => [uid, token, newPassword];
}

class RequestPhoneLoginEvent extends AuthEvent {
  final String phoneNumber;
  final String turnstileToken;

  const RequestPhoneLoginEvent({
    required this.phoneNumber,
    required this.turnstileToken,
  });

  @override
  List<Object> get props => [phoneNumber, turnstileToken];
}

class VerifyPhoneLoginEvent extends AuthEvent {
  final String phoneNumber;
  final String verificationCode;
  final String? name;

  const VerifyPhoneLoginEvent({
    required this.phoneNumber,
    required this.verificationCode,
    this.name,
  });

  @override
  List<Object?> get props => [phoneNumber, verificationCode, name];
}

class RegisterWithPhoneEvent extends AuthEvent {
  final String name;
  final String phoneNumber;
  final String turnstileToken;

  const RegisterWithPhoneEvent({
    required this.name,
    required this.phoneNumber,
    required this.turnstileToken,
  });

  @override
  List<Object> get props => [name, phoneNumber, turnstileToken];
}

class LoginWithGoogleEvent extends AuthEvent {
  final String idToken;

  const LoginWithGoogleEvent({required this.idToken});

  @override
  List<Object> get props => [idToken];
}

class LoginWithAppleEvent extends AuthEvent {
  final String idToken;
  final String nonce;
  final String? name;

  const LoginWithAppleEvent({
    required this.idToken,
    required this.nonce,
    this.name,
  });

  @override
  List<Object?> get props => [idToken, nonce, name];
}

class LoginWithFacebookEvent extends AuthEvent {
  final String accessToken;

  final String? nonce;

  const LoginWithFacebookEvent({required this.accessToken, this.nonce});

  @override
  List<Object?> get props => [accessToken, nonce];
}

class RefreshCurrentUserEvent extends AuthEvent {
  const RefreshCurrentUserEvent();
}

class ClearErrorEvent extends AuthEvent {
  const ClearErrorEvent();
}
