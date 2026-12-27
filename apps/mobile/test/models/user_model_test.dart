import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/user_model.dart';

void main() {
  group('User Model', () {
    group('constructor', () {
      test('creates User with required fields', () {
        final user = User(id: '1', name: 'Test User');

        expect(user.id, '1');
        expect(user.name, 'Test User');
        expect(user.email, null);
        expect(user.phoneNumber, null);
        expect(user.profilePhotoUrl, null);
        expect(user.bio, null);
        expect(user.birthdate, null);
        expect(user.emailVerified, false);
        expect(user.emailVerifiedAt, null);
        expect(user.googleId, null);
        expect(user.appleId, null);
        expect(user.facebookId, null);
      });

      test('creates User with all fields', () {
        final birthdate = DateTime(1990, 1, 1);
        final emailVerifiedAt = DateTime(2023, 1, 1);

        final user = User(
          id: '1',
          name: 'Test User',
          email: 'test@example.com',
          phoneNumber: '+1234567890',
          profilePhotoUrl: 'https://example.com/photo.jpg',
          bio: 'Test bio',
          birthdate: birthdate,
          emailVerified: true,
          emailVerifiedAt: emailVerifiedAt,
          googleId: 'google123',
          appleId: 'apple123',
          facebookId: 'facebook123',
        );

        expect(user.id, '1');
        expect(user.name, 'Test User');
        expect(user.email, 'test@example.com');
        expect(user.phoneNumber, '+1234567890');
        expect(user.profilePhotoUrl, 'https://example.com/photo.jpg');
        expect(user.bio, 'Test bio');
        expect(user.birthdate, birthdate);
        expect(user.emailVerified, true);
        expect(user.emailVerifiedAt, emailVerifiedAt);
        expect(user.googleId, 'google123');
        expect(user.appleId, 'apple123');
        expect(user.facebookId, 'facebook123');
      });
    });

    group('fromJson', () {
      test('creates User from JSON with minimal data', () {
        final json = {'id': '1', 'name': 'Test User'};

        final user = User.fromJson(json);

        expect(user.id, '1');
        expect(user.name, 'Test User');
        expect(user.email, null);
        expect(user.phoneNumber, null);
        expect(user.profilePhotoUrl, null);
        expect(user.bio, null);
        expect(user.birthdate, null);
        expect(user.emailVerified, false);
        expect(user.emailVerifiedAt, null);
        expect(user.googleId, null);
        expect(user.appleId, null);
        expect(user.facebookId, null);
      });

      test('creates User from JSON with all fields', () {
        final json = {
          'id': '1',
          'name': 'Test User',
          'email': 'test@example.com',
          'phoneNumber': '+1234567890',
          'profilePhotoUrl': 'https://example.com/photo.jpg',
          'bio': 'Test bio',
          'birthdate': '1990-01-01T00:00:00.000Z',
          'emailVerified': true,
          'emailVerifiedAt': '2023-01-01T00:00:00.000Z',
          'googleId': 'google123',
          'appleId': 'apple123',
          'facebookId': 'facebook123',
        };

        final user = User.fromJson(json);

        expect(user.id, '1');
        expect(user.name, 'Test User');
        expect(user.email, 'test@example.com');
        expect(user.phoneNumber, '+1234567890');
        expect(user.profilePhotoUrl, 'https://example.com/photo.jpg');
        expect(user.bio, 'Test bio');
        expect(user.birthdate, DateTime.parse('1990-01-01T00:00:00.000Z'));
        expect(user.emailVerified, true);
        expect(
          user.emailVerifiedAt,
          DateTime.parse('2023-01-01T00:00:00.000Z'),
        );
        expect(user.googleId, 'google123');
        expect(user.appleId, 'apple123');
        expect(user.facebookId, 'facebook123');
      });

      test('handles null birthdate and emailVerifiedAt', () {
        final json = {
          'id': '1',
          'name': 'Test User',
          'birthdate': null,
          'emailVerifiedAt': null,
        };

        final user = User.fromJson(json);

        expect(user.birthdate, null);
        expect(user.emailVerifiedAt, null);
      });

      test('handles missing emailVerified field (defaults to false)', () {
        final json = {'id': '1', 'name': 'Test User'};

        final user = User.fromJson(json);

        expect(user.emailVerified, false);
      });

      test('handles explicit emailVerified false', () {
        final json = {'id': '1', 'name': 'Test User', 'emailVerified': false};

        final user = User.fromJson(json);

        expect(user.emailVerified, false);
      });

      test('parses date strings correctly', () {
        final json = {
          'id': '1',
          'name': 'Test User',
          'birthdate': '1990-06-15T14:30:00.000Z',
          'emailVerifiedAt': '2023-12-25T23:59:59.999Z',
        };

        final user = User.fromJson(json);

        expect(user.birthdate, DateTime.parse('1990-06-15T14:30:00.000Z'));
        expect(
          user.emailVerifiedAt,
          DateTime.parse('2023-12-25T23:59:59.999Z'),
        );
      });
    });

    group('toJson', () {
      test('converts User to JSON with minimal data', () {
        final user = User(id: '1', name: 'Test User');

        final json = user.toJson();

        expect(json, {
          'id': '1',
          'name': 'Test User',
          'email': null,
          'phoneNumber': null,
          'profilePhotoUrl': null,
          'bio': null,
          'birthdate': null,
          'emailVerified': false,
          'emailVerifiedAt': null,
          'googleId': null,
          'appleId': null,
          'facebookId': null,
        });
      });

      test('converts User to JSON with all fields', () {
        final birthdate = DateTime(1990, 1, 1);
        final emailVerifiedAt = DateTime(2023, 1, 1);

        final user = User(
          id: '1',
          name: 'Test User',
          email: 'test@example.com',
          phoneNumber: '+1234567890',
          profilePhotoUrl: 'https://example.com/photo.jpg',
          bio: 'Test bio',
          birthdate: birthdate,
          emailVerified: true,
          emailVerifiedAt: emailVerifiedAt,
          googleId: 'google123',
          appleId: 'apple123',
          facebookId: 'facebook123',
        );

        final json = user.toJson();

        expect(json, {
          'id': '1',
          'name': 'Test User',
          'email': 'test@example.com',
          'phoneNumber': '+1234567890',
          'profilePhotoUrl': 'https://example.com/photo.jpg',
          'bio': 'Test bio',
          'birthdate': birthdate.toIso8601String(),
          'emailVerified': true,
          'emailVerifiedAt': emailVerifiedAt.toIso8601String(),
          'googleId': 'google123',
          'appleId': 'apple123',
          'facebookId': 'facebook123',
        });
      });

      test('handles null dates correctly', () {
        final user = User(
          id: '1',
          name: 'Test User',
          birthdate: null,
          emailVerifiedAt: null,
        );

        final json = user.toJson();

        expect(json['birthdate'], null);
        expect(json['emailVerifiedAt'], null);
      });
    });

    group('serialization round trip', () {
      test('maintains data integrity through JSON conversion', () {
        final originalUser = User(
          id: '1',
          name: 'Test User',
          email: 'test@example.com',
          phoneNumber: '+1234567890',
          profilePhotoUrl: 'https://example.com/photo.jpg',
          bio: 'Test bio',
          birthdate: DateTime(1990, 1, 1),
          emailVerified: true,
          emailVerifiedAt: DateTime(2023, 1, 1),
          googleId: 'google123',
          appleId: 'apple123',
          facebookId: 'facebook123',
        );

        final json = originalUser.toJson();
        final deserializedUser = User.fromJson(json);

        expect(deserializedUser.id, originalUser.id);
        expect(deserializedUser.name, originalUser.name);
        expect(deserializedUser.email, originalUser.email);
        expect(deserializedUser.phoneNumber, originalUser.phoneNumber);
        expect(deserializedUser.profilePhotoUrl, originalUser.profilePhotoUrl);
        expect(deserializedUser.bio, originalUser.bio);
        expect(deserializedUser.birthdate, originalUser.birthdate);
        expect(deserializedUser.emailVerified, originalUser.emailVerified);
        expect(deserializedUser.emailVerifiedAt, originalUser.emailVerifiedAt);
        expect(deserializedUser.googleId, originalUser.googleId);
        expect(deserializedUser.appleId, originalUser.appleId);
        expect(deserializedUser.facebookId, originalUser.facebookId);
      });
    });
  });
}
