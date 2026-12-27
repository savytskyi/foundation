import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_app/models/faq_model.dart';
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/repositories/settings_repository.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:mockito/mockito.dart';

import '../blocs/auth/auth_bloc_test.mocks.dart' show MockApiClient;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('SettingsRepository', () {
    late MockApiClient mockApiClient;
    late SettingsRepository repository;

    final userJson = {
      'id': 'user-1',
      'name': 'Test User',
      'email': 'test@example.com',
      'emailVerified': true,
    };

    setUp(() {
      mockApiClient = MockApiClient();
      when(mockApiClient.baseUrl).thenReturn('http://test');
      repository = SettingsRepository(apiClient: mockApiClient);
    });

    test('requestEmailUpdate posts new email', () async {
      when(
        mockApiClient.post(
          '/api/settings/email/request-update',
          data: anyNamed('data'),
        ),
      ).thenAnswer((_) async => null);

      await repository.requestEmailUpdate('new@example.com');

      verify(
        mockApiClient.post(
          '/api/settings/email/request-update',
          data: {'newEmail': 'new@example.com'},
        ),
      ).called(1);
    });

    test('verifyEmailUpdate returns user from response', () async {
      when(
        mockApiClient.post(
          '/api/settings/email/verify-update',
          data: anyNamed('data'),
        ),
      ).thenAnswer((_) async => {'user': userJson});

      final user = await repository.verifyEmailUpdate('token-1');

      expect(user, isA<User>());
      expect(user.id, 'user-1');
      verify(
        mockApiClient.post(
          '/api/settings/email/verify-update',
          data: {'token': 'token-1'},
        ),
      ).called(1);
    });

    test('requestPhoneUpdate posts phone number', () async {
      when(
        mockApiClient.post('/api/auth/phone/update', data: anyNamed('data')),
      ).thenAnswer((_) async => null);

      await repository.requestPhoneUpdate('+123456789');

      verify(
        mockApiClient.post(
          '/api/auth/phone/update',
          data: {'phoneNumber': '+123456789'},
        ),
      ).called(1);
    });

    test('verifyPhoneUpdate returns user from response', () async {
      when(
        mockApiClient.post(
          '/api/auth/phone/update/verify',
          data: anyNamed('data'),
        ),
      ).thenAnswer((_) async => {'user': userJson});

      final user = await repository.verifyPhoneUpdate('+123456789', '1234');

      expect(user, isA<User>());
      expect(user.name, 'Test User');
      verify(
        mockApiClient.post(
          '/api/auth/phone/update/verify',
          data: {'phoneNumber': '+123456789', 'verificationCode': '1234'},
        ),
      ).called(1);
    });

    test('connectSocialAccount returns user', () async {
      when(
        mockApiClient.post(
          '/api/settings/social/connect',
          data: anyNamed('data'),
        ),
      ).thenAnswer((_) async => {'user': userJson});

      final user = await repository.connectSocialAccount('google', 'token');

      expect(user, isA<User>());
      expect(user.id, 'user-1');
      verify(
        mockApiClient.post(
          '/api/settings/social/connect',
          data: {'provider': 'google', 'authToken': 'token'},
        ),
      ).called(1);
    });

    test('connectSocialAccount includes nonce when provided', () async {
      when(
        mockApiClient.post(
          '/api/settings/social/connect',
          data: anyNamed('data'),
        ),
      ).thenAnswer((_) async => {'user': userJson});

      await repository.connectSocialAccount(
        'apple',
        'token',
        nonce: 'apple-nonce',
      );

      verify(
        mockApiClient.post(
          '/api/settings/social/connect',
          data: {
            'provider': 'apple',
            'authToken': 'token',
            'nonce': 'apple-nonce',
          },
        ),
      ).called(1);
    });

    test('disconnectSocialAccount returns user', () async {
      when(
        mockApiClient.delete('/api/settings/social/google'),
      ).thenAnswer((_) async => {'user': userJson});

      final user = await repository.disconnectSocialAccount('google');

      expect(user, isA<User>());
      expect(user.email, 'test@example.com');
      verify(mockApiClient.delete('/api/settings/social/google')).called(1);
    });

    test('getFAQs returns parsed list', () async {
      final faqJson = [
        {
          'id': 'faq-1',
          'question': 'Q1',
          'answer': 'A1',
          'createdAt': DateTime.utc(2024, 1, 1).toIso8601String(),
          'updatedAt': DateTime.utc(2024, 1, 2).toIso8601String(),
        },
      ];
      when(
        mockApiClient.get('/api/settings/faqs'),
      ).thenAnswer((_) async => faqJson);

      final faqs = await repository.getFAQs();

      expect(faqs, isA<List<FAQ>>());
      expect(faqs.length, 1);
      expect(faqs.first.question, 'Q1');
    });

    test('an unreadable FAQ answer is an error, not an empty list', () async {
      when(
        mockApiClient.get('/api/settings/faqs'),
      ).thenAnswer((_) async => {'error': 'bad'});

      await expectLater(repository.getFAQs(), throwsA(isA<ApiException>()));
    });

    test('submitSupportRequest posts payload', () async {
      when(
        mockApiClient.post('/api/settings/support', data: anyNamed('data')),
      ).thenAnswer((_) async => null);

      await repository.submitSupportRequest(
        title: 'Help',
        email: 'test@example.com',
        description: 'Details',
        isBugReport: true,
      );

      verify(
        mockApiClient.post(
          '/api/settings/support',
          data: {
            'title': 'Help',
            'email': 'test@example.com',
            'description': 'Details',
            'isBugReport': true,
          },
        ),
      ).called(1);
    });

    test('privacy and terms urls use baseUrl', () {
      expect(
        repository.getPrivacyPolicyUrl(),
        'http://test/api/settings/privacy-policy',
      );
      expect(
        repository.getTermsOfServiceUrl(),
        'http://test/api/settings/terms-of-service',
      );
    });
  });
}
