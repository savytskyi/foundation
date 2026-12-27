// lib/repositories/settings_repository.dart
import 'package:flutter_app/models/user_model.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/models/faq_model.dart';

class SettingsRepository {
  final ApiClient _apiClient;

  SettingsRepository({required ApiClient apiClient}) : _apiClient = apiClient;

  // Sensitive changes need the password of accounts that have one
  // (`PASSWORD_REQUIRED`). Request email update
  Future<void> requestEmailUpdate(String newEmail, {String? password}) async {
    await _apiClient.post(
      '/api/settings/email/request-update',
      data: {'newEmail': newEmail, if (password != null) 'password': password},
    );
  }

  // Verify email update
  Future<User> verifyEmailUpdate(String token) async {
    final response = await _apiClient.post(
      '/api/settings/email/verify-update',
      data: {'token': token},
    );
    return User.fromJson(expectMap(expectMap(response)['user']));
  }

  // Request phone number update
  Future<void> requestPhoneUpdate(String phoneNumber) async {
    await _apiClient.post(
      '/api/auth/phone/update',
      data: {'phoneNumber': phoneNumber},
    );
  }

  // Verify phone number update
  Future<User> verifyPhoneUpdate(
    String phoneNumber,
    String code, {
    String? password,
  }) async {
    final response = await _apiClient.post(
      '/api/auth/phone/update/verify',
      data: {
        'phoneNumber': phoneNumber,
        'verificationCode': code,
        if (password != null) 'password': password,
      },
    );
    return User.fromJson(expectMap(expectMap(response)['user']));
  }

  // Connect social account
  Future<User> connectSocialAccount(
    String provider,
    String authToken, {
    String? nonce,
    String? password,
  }) async {
    final data = <String, dynamic>{
      'provider': provider,
      'authToken': authToken,
      if (password != null) 'password': password,
    };
    if (nonce != null && nonce.isNotEmpty) {
      data['nonce'] = nonce;
    }

    final response = await _apiClient.post(
      '/api/settings/social/connect',
      data: data,
    );
    return User.fromJson(expectMap(expectMap(response)['user']));
  }

  // Disconnect social account
  Future<User> disconnectSocialAccount(String provider) async {
    final response = await _apiClient.delete('/api/settings/social/$provider');
    return User.fromJson(expectMap(expectMap(response)['user']));
  }

  // Get FAQs
  Future<List<FAQ>> getFAQs() async {
    final response = await _apiClient.get('/api/settings/faqs');
    // Older servers wrap the list.
    final faqs = response is Map ? response['faqs'] : response;
    return expectList(faqs).map((faq) => FAQ.fromJson(expectMap(faq))).toList();
  }

  // Submit support request
  Future<void> submitSupportRequest({
    required String title,
    String? email,
    required String description,
    bool isBugReport = false,
  }) async {
    await _apiClient.post(
      '/api/settings/support',
      data: {
        'title': title,
        if (email?.trim().isNotEmpty ?? false) 'email': email!.trim(),
        'description': description,
        'isBugReport': isBugReport,
      },
    );
  }

  // Get privacy policy URL
  String getPrivacyPolicyUrl() {
    return '${_apiClient.baseUrl}/api/settings/privacy-policy';
  }

  // Get terms of service URL
  String getTermsOfServiceUrl() {
    return '${_apiClient.baseUrl}/api/settings/terms-of-service';
  }
}
