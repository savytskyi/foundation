import 'package:flutter_app/models/consent_model.dart';

class User {
  final String id;
  final String name;
  final String? email;
  final String? phoneNumber;
  final String? profilePhotoUrl;
  final String? bio;
  final DateTime? birthdate;
  final bool emailVerified;
  final DateTime? emailVerifiedAt;
  // Add social auth fields
  final String? googleId;
  final String? appleId;
  final String? facebookId;

  /// Null when the server does not say.
  final bool? hasPassword;

  /// Null when the user was never asked, or the server does not say.
  final Consent? consent;

  User({
    required this.id,
    required this.name,
    this.email,
    this.phoneNumber,
    this.profilePhotoUrl,
    this.bio,
    this.birthdate,
    this.emailVerified = false,
    this.emailVerifiedAt,
    this.googleId,
    this.appleId,
    this.facebookId,
    this.hasPassword,
    this.consent,
  });

  factory User.fromJson(Map<String, dynamic> json) {
    return User(
      id: json['id'],
      name: json['name'],
      phoneNumber: json['phoneNumber'],
      email: json['email'],
      profilePhotoUrl: json['profilePhotoUrl'],
      bio: json['bio'],
      birthdate: json['birthdate'] != null
          ? DateTime.parse(json['birthdate'])
          : null,
      emailVerified: json['emailVerified'] ?? false,
      emailVerifiedAt: json['emailVerifiedAt'] != null
          ? DateTime.parse(json['emailVerifiedAt'])
          : null,
      googleId: json['googleId'],
      appleId: json['appleId'],
      facebookId: json['facebookId'],
      hasPassword: json['hasPassword'],
      consent: Consent.fromJson(json['consent']),
    );
  }

  User withConsent(Consent consent) =>
      User.fromJson({...toJson(), 'consent': consent.toJson()});

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'name': name,
      'email': email,
      'phoneNumber': phoneNumber,
      'profilePhotoUrl': profilePhotoUrl,
      'bio': bio,
      'birthdate': birthdate?.toIso8601String(),
      'emailVerified': emailVerified,
      'emailVerifiedAt': emailVerifiedAt?.toIso8601String(),
      'googleId': googleId,
      'appleId': appleId,
      'facebookId': facebookId,
      if (hasPassword != null) 'hasPassword': hasPassword,
      if (consent != null) 'consent': consent!.toJson(),
    };
  }
}
