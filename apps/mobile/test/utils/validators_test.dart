import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/utils/validators.dart';

void main() {
  group('Validators', () {
    group('validateEmail', () {
      test('returns null for valid email addresses', () {
        expect(Validators.validateEmail('test@example.com'), null);
        expect(Validators.validateEmail('user@domain.org'), null);
        expect(Validators.validateEmail('name@company.co.uk'), null);
        expect(Validators.validateEmail('test.email@domain.com'), null);
        expect(Validators.validateEmail('user+tag@example.net'), null);
      });

      test('returns error message for null input', () {
        expect(Validators.validateEmail(null), 'Please enter your email');
      });

      test('returns error message for empty input', () {
        expect(Validators.validateEmail(''), 'Please enter your email');
        expect(
          Validators.validateEmail('   '),
          'Please enter a valid email',
        ); // Whitespace is not empty but invalid email
      });

      test('returns error message for emails without @', () {
        expect(
          Validators.validateEmail('testexample.com'),
          'Please enter a valid email',
        );
        expect(
          Validators.validateEmail('test.example.com'),
          'Please enter a valid email',
        );
        expect(
          Validators.validateEmail('user.domain.org'),
          'Please enter a valid email',
        );
      });

      test('returns error message for emails without .', () {
        expect(
          Validators.validateEmail('test@example'),
          'Please enter a valid email',
        );
        expect(
          Validators.validateEmail('user@domain'),
          'Please enter a valid email',
        );
        expect(
          Validators.validateEmail('name@company'),
          'Please enter a valid email',
        );
      });

      test('returns error message for emails without both @ and .', () {
        expect(
          Validators.validateEmail('testexample'),
          'Please enter a valid email',
        );
        expect(
          Validators.validateEmail('invalid'),
          'Please enter a valid email',
        );
        expect(
          Validators.validateEmail('notanemail'),
          'Please enter a valid email',
        );
      });

      test('accepts minimal valid email format', () {
        expect(Validators.validateEmail('a@b.c'), null);
        expect(Validators.validateEmail('x@y.z'), null);
      });
    });

    group('validatePassword', () {
      test('returns null for valid passwords', () {
        expect(Validators.validatePassword('password'), null);
        expect(Validators.validatePassword('123456'), null);
        expect(Validators.validatePassword('abcdef'), null);
        expect(Validators.validatePassword('strongPassword123!'), null);
        expect(Validators.validatePassword('exactly6'), null);
      });

      test('returns error message for null input', () {
        expect(Validators.validatePassword(null), 'Please enter a password');
      });

      test('returns error message for empty input', () {
        expect(Validators.validatePassword(''), 'Please enter a password');
        expect(Validators.validateNewPassword(''), 'Please enter a password');
      });

      test('accepts any existing password at login', () {
        expect(Validators.validatePassword('short'), null);
      });

      test('requires 8 to 72 characters for a new password', () {
        expect(Validators.validateNewPassword('1234567'), isNotNull);
        expect(Validators.validateNewPassword('12345678'), null);
        expect(Validators.validateNewPassword('a' * 72), null);
        expect(Validators.validateNewPassword('a' * 73), isNotNull);
      });
    });

    group('validateName', () {
      test('returns null for valid names', () {
        expect(Validators.validateName('John'), null);
        expect(Validators.validateName('Jane Doe'), null);
        expect(Validators.validateName('Mary-Jane'), null);
        expect(Validators.validateName('José'), null);
        expect(Validators.validateName('O\'Connor'), null);
        expect(Validators.validateName('李小明'), null);
        expect(Validators.validateName('a'), null);
      });

      test('returns error message for null input', () {
        expect(Validators.validateName(null), 'Please enter your name');
      });

      test('returns error message for empty input', () {
        expect(Validators.validateName(''), 'Please enter your name');
        expect(
          Validators.validateName('   '),
          null,
        ); // Whitespace is accepted as a name
      });

      test('accepts names with special characters', () {
        expect(Validators.validateName('Jean-Claude'), null);
        expect(Validators.validateName('Mary O\'Brien'), null);
        expect(Validators.validateName('José María'), null);
        expect(Validators.validateName('Anne-Marie'), null);
      });

      test('accepts names with numbers', () {
        expect(Validators.validateName('John2'), null);
        expect(Validators.validateName('User123'), null);
      });
    });

    group('validateRequired', () {
      test('returns null for valid inputs', () {
        expect(Validators.validateRequired('value', 'field'), null);
        expect(Validators.validateRequired('test', 'username'), null);
        expect(Validators.validateRequired('123', 'phone'), null);
        expect(Validators.validateRequired('a', 'code'), null);
      });

      test('returns error message for null input', () {
        expect(
          Validators.validateRequired(null, 'email'),
          'Please enter your email',
        );
        expect(
          Validators.validateRequired(null, 'username'),
          'Please enter your username',
        );
        expect(
          Validators.validateRequired(null, 'phone number'),
          'Please enter your phone number',
        );
      });

      test('returns error message for empty input', () {
        expect(
          Validators.validateRequired('', 'email'),
          'Please enter your email',
        );
        expect(
          Validators.validateRequired('', 'username'),
          'Please enter your username',
        );
        expect(
          Validators.validateRequired('   ', 'phone'),
          null,
        ); // Whitespace is not empty
      });

      test('uses correct field name in error message', () {
        expect(
          Validators.validateRequired('', 'first name'),
          'Please enter your first name',
        );
        expect(
          Validators.validateRequired(null, 'last name'),
          'Please enter your last name',
        );
        expect(
          Validators.validateRequired('', 'address'),
          'Please enter your address',
        );
        expect(
          Validators.validateRequired(null, 'bio'),
          'Please enter your bio',
        );
      });

      test('accepts any non-empty string', () {
        expect(Validators.validateRequired(' valid ', 'field'), null);
        expect(Validators.validateRequired('123!@#', 'field'), null);
        expect(
          Validators.validateRequired('special chars: éñü', 'field'),
          null,
        );
      });
    });

    group('edge cases', () {
      test('handles whitespace-only inputs correctly', () {
        expect(
          Validators.validateEmail('   '),
          'Please enter a valid email',
        ); // Whitespace is invalid email format
        expect(
          Validators.validateName('   '),
          null,
        ); // Whitespace is accepted as name
        expect(
          Validators.validateRequired('   ', 'field'),
          null,
        ); // Whitespace is not empty
      });

      test('handles very long inputs', () {
        final longString = 'a' * 1000;
        expect(Validators.validateName(longString), null);
        expect(Validators.validatePassword(longString), null);
        expect(Validators.validateRequired(longString, 'field'), null);
      });

      test('handles unicode characters', () {
        expect(Validators.validateName('José María'), null);
        expect(Validators.validateName('李小明'), null);
        expect(Validators.validateName('محمد'), null);
        expect(Validators.validateEmail('test@例え.テスト'), null);
      });
    });
  });
}
