import 'dart:async';
import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:mockito/annotations.dart';
import 'package:mockito/mockito.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter_app/repositories/auth_repository.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/attribution_service.dart';
import 'package:flutter_app/models/user_model.dart';

import '../support/consent.dart';
import '../blocs/auth/auth_bloc_test.mocks.dart' show MockApiClient;
import '../support/session.dart';

@GenerateMocks([ApiClient])
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('AuthRepository', () {
    late AuthRepository authRepository;
    late MockApiClient mockApiClient;
    late MockClient mockHttpClient;
    late User testUser;

    setUp(() async {
      SharedPreferences.setMockInitialValues({});
      await AttributionService().resetForTesting();
      mockApiClient = MockApiClient();
      when(mockApiClient.baseUrl).thenReturn('http://test');
      mockHttpClient = MockClient((request) async {
        return http.Response('{"detail":"bad"}', 500);
      });
      authRepository = AuthRepository(
        apiClient: mockApiClient,
        httpClient: mockHttpClient,
      );
      testUser = User(
        id: '1',
        name: 'Test User',
        email: 'test@example.com',
        phoneNumber: '+1234567890',
        emailVerified: true,
      );
    });

    tearDown(() async {
      await AttributionService().resetForTesting();
    });

    group('constructor and getters', () {
      test('creates AuthRepository with API client', () {
        expect(authRepository.apiClient, mockApiClient);
      });

      test('closes injected HTTP client', () {
        final trackingClient = _CloseTrackingClient();
        final repository = AuthRepository(
          apiClient: mockApiClient,
          httpClient: trackingClient,
        );

        repository.close();

        expect(trackingClient.closed, isTrue);
      });
    });

    group('getCurrentUser', () {
      const unauthorized = ApiException('Unauthorized', statusCode: 401);

      test('returns null without asking the server when signed out', () async {
        expect(await authRepository.getCurrentUser(), isNull);
        verifyNever(mockApiClient.get(any));
      });

      test('returns and caches the user sent by the server', () async {
        await storeSession(user: testUser);
        when(
          mockApiClient.get('/api/users/me/'),
        ).thenAnswer((_) async => User(id: '1', name: 'Updated User').toJson());

        final result = await authRepository.getCurrentUser();

        expect(result?.name, 'Updated User');
        expect((await storedSession())?.user?.name, 'Updated User');
      });

      for (final error in <Object>[
        const ApiException.network(),
        const ApiException('Too many requests', statusCode: 429),
        const ApiException('Server error', statusCode: 500),
        const ApiException('Account restricted', statusCode: 403),
        // Status codes count, not words in the text.
        Exception('API error: 4010 Unauthorized'),
      ]) {
        test('falls back to the cached user on "$error"', () async {
          await storeSession(user: testUser);
          when(mockApiClient.get('/api/users/me/')).thenThrow(error);

          final result = await authRepository.getCurrentUser();

          expect(result?.email, testUser.email);
          expect((await storedSession())?.refresh, 'refresh_token');
        });
      }

      test('reports 401 instead of the cached user', () async {
        await storeSession(user: testUser);
        when(mockApiClient.get('/api/users/me/')).thenThrow(unauthorized);

        await expectLater(
          authRepository.getCurrentUser(),
          throwsA(
            isA<ApiException>().having((e) => e.isUnauthorized, '401', isTrue),
          ),
        );
      });

      test('a slow profile response cannot revive an ended session', () async {
        await storeSession(user: testUser);
        when(mockApiClient.get('/api/users/me/')).thenAnswer((_) async {
          await authRepository.clearLocalSession();
          return testUser.toJson();
        });

        await expectLater(
          authRepository.getCurrentUser(),
          throwsA(isA<ApiException>()),
        );

        expect(await storedSession(), isNull);
      });
    });

    group('login', () {
      test('successfully logs in user with email and password', () async {
        when(
          mockApiClient.post(
            '/api/auth/login/',
            data: {'email': 'test@example.com', 'password': 'password123'},
          ),
        ).thenAnswer(
          (_) async => {
            'access': 'access_token',
            'refresh': 'refresh_token',
            'user': testUser.toJson(),
          },
        );

        final result = await authRepository.login(
          'test@example.com',
          'password123',
        );

        expect(result.id, testUser.id);
        final session = await storedSession();
        expect(session?.access, 'access_token');
        expect(session?.refresh, 'refresh_token');
        expect(session?.user?.id, testUser.id);
      });

      test('keeps tokens out of plain-text preferences', () async {
        when(
          mockApiClient.post('/api/auth/login/', data: anyNamed('data')),
        ).thenAnswer(
          (_) async => {
            'access': 'access_token',
            'refresh': 'refresh_token',
            'user': testUser.toJson(),
          },
        );

        await authRepository.login('test@example.com', 'password123');

        final prefs = await SharedPreferences.getInstance();
        final values = prefs.getKeys().map(prefs.get).join();
        expect(values, isNot(contains('access_token')));
        expect(values, isNot(contains('refresh_token')));
        expect(values, isNot(contains(testUser.email)));
      });

      test('throws exception when login API call fails', () async {
        when(
          mockApiClient.post('/api/auth/login/', data: anyNamed('data')),
        ).thenThrow(Exception('Invalid credentials'));

        expect(
          () => authRepository.login('test@example.com', 'wrong_password'),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Login failed'),
            ),
          ),
        );
      });

      test('rejects a response without a user and stores nothing', () async {
        when(
          mockApiClient.post('/api/auth/login/', data: anyNamed('data')),
        ).thenAnswer(
          (_) async => {'access': 'access_token', 'refresh': 'refresh_token'},
        );

        await expectLater(
          authRepository.login('test@example.com', 'password123'),
          throwsA(isA<ApiException>()),
        );
        expect(await storedSession(), isNull);
      });

      test('includes attribution when available', () async {
        giveConsent();
        await AttributionService().captureUri(
          Uri.parse(
            'https://app.example.com/?utm_source=google&gclid=gclid-123',
          ),
        );

        when(
          mockApiClient.post('/api/auth/login/', data: anyNamed('data')),
        ).thenAnswer(
          (_) async => {
            'access': 'access_token',
            'refresh': 'refresh_token',
            'user': testUser.toJson(),
          },
        );

        await authRepository.login('test@example.com', 'password123');

        final loginCall =
            verify(
                  mockApiClient.post(
                    '/api/auth/login/',
                    data: captureAnyNamed('data'),
                  ),
                ).captured.single
                as Map<String, dynamic>;

        expect(loginCall['attribution'], isA<Map<String, dynamic>>());
        expect(loginCall['attribution']['anonymousId'], isNotEmpty);
        expect(loginCall['attribution']['utmSource'], 'google');
        expect(loginCall['attribution']['gclid'], 'gclid-123');
      });
    });

    group('register', () {
      test('successfully registers new user', () async {
        final registerResponse = {
          'access': 'access_token',
          'refresh': 'refresh_token',
          'user': testUser.toJson(),
        };

        when(
          mockApiClient.post(
            '/api/auth/register/',
            data: {
              'email': 'test@example.com',
              'password': 'password123',
              'name': 'Test User',
            },
          ),
        ).thenAnswer((_) async => registerResponse);

        final result = await authRepository.register(
          name: 'Test User',
          email: 'test@example.com',
          password: 'password123',
        );

        expect(result.id, testUser.id);
        expect(result.email, testUser.email);

        final session = await storedSession();
        expect(session?.access, 'access_token');
        expect(session?.refresh, 'refresh_token');

        verify(
          mockApiClient.post('/api/auth/register/', data: anyNamed('data')),
        ).called(1);
        verifyNever(
          mockApiClient.post('/api/auth/login/', data: anyNamed('data')),
        );
      });

      test(
        'throws exception when registration response is missing tokens',
        () async {
          final registerResponse = {'user': testUser.toJson()};

          when(
            mockApiClient.post('/api/auth/register/', data: anyNamed('data')),
          ).thenAnswer((_) async => registerResponse);

          expect(
            () => authRepository.register(
              name: 'Test User',
              email: 'test@example.com',
              password: 'password123',
            ),
            throwsA(
              isA<Exception>().having(
                (e) => e.toString(),
                'message',
                contains('Registration failed'),
              ),
            ),
          );
        },
      );

      test('throws exception when registration fails', () async {
        when(
          mockApiClient.post('/api/auth/register/', data: anyNamed('data')),
        ).thenThrow(Exception('Email already exists'));

        expect(
          () => authRepository.register(
            name: 'Test User',
            email: 'test@example.com',
            password: 'password123',
          ),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Registration failed'),
            ),
          ),
        );
      });
    });

    group('refreshSession', () {
      AuthRepository repositoryAnswering(
        Future<http.Response> Function(http.Request request) answer,
      ) => AuthRepository(
        apiClient: mockApiClient,
        httpClient: MockClient(answer),
      );

      http.Response newTokens() => http.Response(
        jsonEncode({'access': 'new_access', 'refresh': 'new_refresh'}),
        200,
      );

      test('stores the rotated tokens and keeps the cached user', () async {
        await storeSession(user: testUser);
        final repository = repositoryAnswering((request) async {
          expect(request.url.toString(), 'http://test/api/auth/refresh/');
          expect(jsonDecode(request.body), {'refreshToken': 'refresh_token'});
          return newTokens();
        });

        expect(
          await repository.refreshSession(),
          SessionRefreshResult.refreshed,
        );

        final session = await storedSession();
        expect(session?.access, 'new_access');
        expect(session?.refresh, 'new_refresh');
        expect(session?.user?.id, testUser.id);
      });

      test('concurrent callers use the refresh token only once', () async {
        await storeSession();
        var requests = 0;
        final repository = repositoryAnswering((_) async {
          requests++;
          await Future<void>.delayed(const Duration(milliseconds: 10));
          return newTokens();
        });

        final results = await Future.wait(
          List.generate(5, (_) => repository.refreshSession()),
        );

        expect(results, everyElement(SessionRefreshResult.refreshed));
        expect(requests, 1);
      });

      for (final status in [403, 408, 429, 500, 503]) {
        test('keeps the session when the server answers $status', () async {
          await storeSession(user: testUser);
          final repository = repositoryAnswering(
            (_) async => http.Response('{}', status),
          );

          expect(
            await repository.refreshSession(),
            SessionRefreshResult.unavailable,
          );
          expect((await storedSession())?.refresh, 'refresh_token');
        });
      }

      test('keeps the session when the device is offline', () async {
        await storeSession(user: testUser);
        final repository = repositoryAnswering(
          (_) async => throw http.ClientException('offline'),
        );

        expect(
          await repository.refreshSession(),
          SessionRefreshResult.unavailable,
        );
        expect((await storedSession())?.refresh, 'refresh_token');
      });

      test('keeps the session when the answer is not from the API', () async {
        await storeSession();
        final repository = repositoryAnswering(
          (_) async => http.Response('<html>Wi-Fi login</html>', 200),
        );

        expect(
          await repository.refreshSession(),
          SessionRefreshResult.unavailable,
        );
        expect((await storedSession())?.refresh, 'refresh_token');
      });

      for (final status in [400, 401]) {
        test('ends the session when the server answers $status', () async {
          await storeSession(user: testUser);
          final repository = repositoryAnswering(
            (_) async => http.Response('{}', status),
          );
          final rejected = expectLater(repository.sessionRejected, emits(null));

          expect(
            await repository.refreshSession(),
            SessionRefreshResult.rejected,
          );
          await rejected;
          expect(await storedSession(), isNull);
        });
      }

      test('a refresh that finishes after logout restores nothing', () async {
        await storeSession();
        late AuthRepository repository;
        repository = repositoryAnswering((_) async {
          await repository.clearLocalSession();
          return newTokens();
        });

        expect(
          await repository.refreshSession(),
          SessionRefreshResult.rejected,
        );
        expect(await storedSession(), isNull);
      });

      test('a late rejection does not sign out the next account', () async {
        await storeSession(refresh: 'first_account');
        final repository = repositoryAnswering((_) async {
          await storeSession(refresh: 'second_account');
          return http.Response('{}', 401);
        });

        await repository.refreshSession();

        expect((await storedSession())?.refresh, 'second_account');
      });

      test('is rejected when nobody is signed in', () async {
        expect(
          await authRepository.refreshSession(),
          SessionRefreshResult.rejected,
        );
      });

      test('closes owned HTTP client after the request', () async {
        await storeSession();
        final ownedClient = _CloseTrackingClient((_) async => newTokens());
        final repository = AuthRepository(
          apiClient: mockApiClient,
          httpClientFactory: () => ownedClient,
        );

        await repository.refreshSession();

        expect(ownedClient.closed, isTrue);
      });
    });

    group('logout', () {
      test('revokes the session on the server', () async {
        await storeSession(user: testUser);
        final ownedClient = _CloseTrackingClient((request) async {
          expect(request.url.toString(), 'http://test/api/auth/logout/');
          expect(request.headers['Authorization'], 'Bearer access_token');
          expect(jsonDecode((request as http.Request).body), {
            'refreshToken': 'refresh_token',
          });
          // Signed out locally before waiting for the network.
          expect(await storedSession(), isNull);
          return http.Response('', 204);
        });
        final repository = AuthRepository(
          apiClient: mockApiClient,
          httpClientFactory: () => ownedClient,
        );

        await repository.logout();
        await Future<void>.delayed(Duration.zero);

        expect(ownedClient.closed, isTrue);
        expect(await storedSession(), isNull);
      });

      test('works offline', () async {
        await storeSession(user: testUser);
        final repository = AuthRepository(
          apiClient: mockApiClient,
          httpClient: MockClient(
            (_) async => throw http.ClientException('offline'),
          ),
        );

        await repository.logout();

        expect(await storedSession(), isNull);
      });

      test(
        'signs out locally before a stalled revocation and waits before reauthenticating',
        () async {
          await storeSession(user: testUser);
          final revocation = Completer<http.Response>();
          final started = Completer<void>();
          final repository = AuthRepository(
            apiClient: mockApiClient,
            httpClient: MockClient((_) {
              started.complete();
              return revocation.future;
            }),
          );
          when(
            mockApiClient.post(
              '/api/auth/login/',
              data: {'email': 'test@example.com', 'password': 'password123'},
            ),
          ).thenAnswer(
            (_) async => {
              'access': 'new-access',
              'refresh': 'new-refresh',
              'user': testUser.toJson(),
            },
          );

          await repository.logout();
          await started.future;
          expect(await storedSession(), isNull);
          final login = repository.login('test@example.com', 'password123');
          await Future<void>.delayed(Duration.zero);
          verifyNever(
            mockApiClient.post('/api/auth/login/', data: anyNamed('data')),
          );
          revocation.completeError(http.ClientException('offline'));
          expect((await login).id, testUser.id);
          expect((await storedSession())?.access, 'new-access');
        },
      );
    });

    group('forgotPassword', () {
      test('successfully sends password reset request', () async {
        when(
          mockApiClient.post(
            '/api/auth/password-reset/',
            data: {'email': 'test@example.com'},
          ),
        ).thenAnswer((_) async => {});

        await authRepository.forgotPassword('test@example.com');

        verify(
          mockApiClient.post(
            '/api/auth/password-reset/',
            data: anyNamed('data'),
          ),
        ).called(1);
      });

      test('throws exception when password reset fails', () async {
        when(
          mockApiClient.post(
            '/api/auth/password-reset/',
            data: anyNamed('data'),
          ),
        ).thenThrow(Exception('Email not found'));

        expect(
          () => authRepository.forgotPassword('test@example.com'),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Password reset request failed'),
            ),
          ),
        );
      });
    });

    group('confirmPasswordReset', () {
      test('successfully confirms password reset', () async {
        await storeSession(user: testUser);

        when(
          mockApiClient.post(
            '/api/auth/password-reset/confirm/uid%2F123/token%2B456',
            data: {'password': 'newpassword123'},
          ),
        ).thenAnswer((_) async => {});

        await authRepository.confirmPasswordReset(
          uid: 'uid/123',
          token: 'token+456',
          newPassword: 'newpassword123',
        );

        verify(
          mockApiClient.post(
            '/api/auth/password-reset/confirm/uid%2F123/token%2B456',
            data: anyNamed('data'),
          ),
        ).called(1);
        expect(await storedSession(), isNull);
      });

      test('throws exception when password reset confirmation fails', () async {
        when(
          mockApiClient.post(any, data: anyNamed('data')),
        ).thenThrow(Exception('Invalid token'));

        expect(
          () => authRepository.confirmPasswordReset(
            uid: 'uid123',
            token: 'invalid_token',
            newPassword: 'newpassword123',
          ),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Password reset confirmation failed'),
            ),
          ),
        );
      });
    });

    group('phone authentication', () {
      test('successfully requests phone login', () async {
        when(
          mockApiClient.post(
            '/api/auth/phone/request/',
            data: {
              'phoneNumber': '+1234567890',
              'turnstileToken': 'turnstile-token',
            },
          ),
        ).thenAnswer((_) async => {});

        await authRepository.requestPhoneLogin(
          '+1234567890',
          turnstileToken: 'turnstile-token',
        );

        verify(
          mockApiClient.post(
            '/api/auth/phone/request/',
            data: anyNamed('data'),
          ),
        ).called(1);
      });

      test('throws exception when phone request fails', () async {
        when(
          mockApiClient.post(
            '/api/auth/phone/request/',
            data: anyNamed('data'),
          ),
        ).thenThrow(Exception('Invalid phone number'));

        expect(
          () => authRepository.requestPhoneLogin(
            '+1234567890',
            turnstileToken: 'turnstile-token',
          ),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Phone login request failed'),
            ),
          ),
        );
      });

      test('successfully verifies phone login', () async {
        final verifyResponse = {
          'access': 'access_token',
          'refresh': 'refresh_token',
          'user': testUser.toJson(),
        };

        when(
          mockApiClient.post(
            '/api/auth/phone/verify/',
            data: {'phoneNumber': '+1234567890', 'verificationCode': '123456'},
          ),
        ).thenAnswer((_) async => verifyResponse);

        final result = await authRepository.verifyPhoneLogin(
          '+1234567890',
          '123456',
        );

        expect(result.id, testUser.id);
        expect(result.email, testUser.email);

        // Verify tokens are saved
        final session = await storedSession();
        expect(session?.access, 'access_token');
        expect(session?.refresh, 'refresh_token');
      });

      test('includes name when verifying phone registration', () async {
        final verifyResponse = {
          'access': 'access_token',
          'refresh': 'refresh_token',
          'user': testUser.toJson(),
        };

        when(
          mockApiClient.post(
            '/api/auth/phone/verify/',
            data: {
              'phoneNumber': '+1234567890',
              'verificationCode': '123456',
              'name': 'Test User',
            },
          ),
        ).thenAnswer((_) async => verifyResponse);

        await authRepository.verifyPhoneLogin(
          '+1234567890',
          '123456',
          name: '  Test User  ',
        );

        verify(
          mockApiClient.post(
            '/api/auth/phone/verify/',
            data: {
              'phoneNumber': '+1234567890',
              'verificationCode': '123456',
              'name': 'Test User',
            },
          ),
        ).called(1);
      });

      test('includes attribution when registering', () async {
        giveConsent();
        await AttributionService().captureUri(
          Uri.parse(
            'https://app.example.com/?utm_source=google&utm_campaign=launch',
          ),
        );

        when(
          mockApiClient.post('/api/auth/register/', data: anyNamed('data')),
        ).thenAnswer(
          (_) async => {
            'access': 'access_token',
            'refresh': 'refresh_token',
            'user': testUser.toJson(),
          },
        );

        await authRepository.register(
          name: 'Test User',
          email: 'test@example.com',
          password: 'password123',
        );

        final registerCall =
            verify(
                  mockApiClient.post(
                    '/api/auth/register/',
                    data: captureAnyNamed('data'),
                  ),
                ).captured.single
                as Map<String, dynamic>;

        expect(registerCall['attribution']['anonymousId'], isNotEmpty);
        expect(registerCall['attribution']['utmSource'], 'google');
        expect(registerCall['attribution']['utmCampaign'], 'launch');
      });

      test('throws exception when phone verification fails', () async {
        when(
          mockApiClient.post('/api/auth/phone/verify/', data: anyNamed('data')),
        ).thenThrow(Exception('Invalid verification code'));

        expect(
          () => authRepository.verifyPhoneLogin('+1234567890', '123456'),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Phone verification failed'),
            ),
          ),
        );
      });
    });

    group('social authentication', () {
      group('Google login', () {
        test('successfully logs in with Google', () async {
          final googleResponse = {
            'access': 'access_token',
            'refresh': 'refresh_token',
            'user': testUser.toJson(),
          };

          when(
            mockApiClient.post(
              '/api/auth/google/',
              data: {'authToken': 'google_id_token'},
            ),
          ).thenAnswer((_) async => googleResponse);

          final result = await authRepository.loginWithGoogle(
            'google_id_token',
          );

          expect(result.id, testUser.id);
          expect(result.email, testUser.email);

          verify(
            mockApiClient.post('/api/auth/google/', data: anyNamed('data')),
          ).called(1);
        });

        test('throws exception when Google login fails', () async {
          when(
            mockApiClient.post('/api/auth/google/', data: anyNamed('data')),
          ).thenThrow(Exception('Invalid Google token'));

          expect(
            () => authRepository.loginWithGoogle('invalid_token'),
            throwsA(
              isA<Exception>().having(
                (e) => e.toString(),
                'message',
                contains('Google login failed'),
              ),
            ),
          );
        });
      });

      group('Apple login', () {
        test('successfully logs in with Apple (with name)', () async {
          final appleResponse = {
            'access': 'access_token',
            'refresh': 'refresh_token',
            'user': testUser.toJson(),
          };

          when(
            mockApiClient.post(
              '/api/auth/apple/',
              data: {
                'authToken': 'apple_id_token',
                'nonce': 'nonce',
                'name': 'John Doe',
              },
            ),
          ).thenAnswer((_) async => appleResponse);

          final result = await authRepository.loginWithApple(
            'apple_id_token',
            nonce: 'nonce',
            name: 'John Doe',
          );

          expect(result.id, testUser.id);
          verify(
            mockApiClient.post('/api/auth/apple/', data: anyNamed('data')),
          ).called(1);
        });

        test('successfully logs in with Apple (without name)', () async {
          final appleResponse = {
            'access': 'access_token',
            'refresh': 'refresh_token',
            'user': testUser.toJson(),
          };

          when(
            mockApiClient.post(
              '/api/auth/apple/',
              data: {'authToken': 'apple_id_token', 'nonce': 'nonce'},
            ),
          ).thenAnswer((_) async => appleResponse);

          await authRepository.loginWithApple('apple_id_token', nonce: 'nonce');

          verify(
            mockApiClient.post('/api/auth/apple/', data: anyNamed('data')),
          ).called(1);
        });

        test('throws exception when Apple login fails', () async {
          when(
            mockApiClient.post('/api/auth/apple/', data: anyNamed('data')),
          ).thenThrow(Exception('Invalid Apple token'));

          expect(
            () =>
                authRepository.loginWithApple('invalid_token', nonce: 'nonce'),
            throwsA(
              isA<Exception>().having(
                (e) => e.toString(),
                'message',
                contains('Apple login failed'),
              ),
            ),
          );
        });
      });

      group('Facebook login', () {
        test('successfully logs in with Facebook', () async {
          final facebookResponse = {
            'access': 'access_token',
            'refresh': 'refresh_token',
            'user': testUser.toJson(),
          };

          when(
            mockApiClient.post(
              '/api/auth/facebook/',
              data: {'authToken': 'facebook_access_token'},
            ),
          ).thenAnswer((_) async => facebookResponse);

          final result = await authRepository.loginWithFacebook(
            'facebook_access_token',
          );

          expect(result.id, testUser.id);
          verify(
            mockApiClient.post('/api/auth/facebook/', data: anyNamed('data')),
          ).called(1);
        });

        test('throws exception when Facebook login fails', () async {
          when(
            mockApiClient.post('/api/auth/facebook/', data: anyNamed('data')),
          ).thenThrow(Exception('Invalid Facebook token'));

          expect(
            () => authRepository.loginWithFacebook('invalid_token'),
            throwsA(
              isA<Exception>().having(
                (e) => e.toString(),
                'message',
                contains('Facebook login failed'),
              ),
            ),
          );
        });
      });
    });

    group('email verification', () {
      test('successfully verifies email from token', () async {
        when(
          mockApiClient.get('/api/auth/verify-email?token=verification_token'),
        ).thenAnswer((_) async => {'success': true, 'user': testUser.toJson()});

        final result = await authRepository.verifyEmailFromToken(
          'verification_token',
        );

        expect(result, true);
        verify(
          mockApiClient.get('/api/auth/verify-email?token=verification_token'),
        ).called(1);
      });

      test('preserves existing tokens when storing verified user', () async {
        final verifiedUser = User(
          id: '1',
          name: 'Verified User',
          email: 'verified@example.com',
          emailVerified: true,
        );
        await storeSession();
        when(
          mockApiClient.get('/api/auth/verify-email?token=verification_token'),
        ).thenAnswer(
          (_) async => {'success': true, 'user': verifiedUser.toJson()},
        );

        final result = await authRepository.verifyEmailFromToken(
          'verification_token',
        );

        expect(result, isTrue);
        final session = await storedSession();
        expect(session?.user?.email, 'verified@example.com');
        expect(session?.access, 'access_token');
        expect(session?.refresh, 'refresh_token');
      });

      test('URL-encodes email verification token', () async {
        when(
          mockApiClient.get(
            '/api/auth/verify-email?token=abc%2B123%26next%3D%2Fprofile%3Fx%3Dy',
          ),
        ).thenAnswer((_) async => {'success': true});

        final result = await authRepository.verifyEmailFromToken(
          'abc+123&next=/profile?x=y',
        );

        expect(result, true);
        verify(
          mockApiClient.get(
            '/api/auth/verify-email?token=abc%2B123%26next%3D%2Fprofile%3Fx%3Dy',
          ),
        ).called(1);
      });

      test('returns false when verification fails', () async {
        when(
          mockApiClient.get('/api/auth/verify-email?token=invalid_token'),
        ).thenAnswer((_) async => {'success': false});

        final result = await authRepository.verifyEmailFromToken(
          'invalid_token',
        );

        expect(result, false);
      });

      test('throws exception when verification API fails', () async {
        when(mockApiClient.get(any)).thenThrow(Exception('API Error'));

        expect(
          () => authRepository.verifyEmailFromToken('token'),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Email verification failed'),
            ),
          ),
        );
      });

      test('successfully resends verification email', () async {
        when(
          mockApiClient.post('/api/auth/resend-verification'),
        ).thenAnswer((_) async => {});

        await authRepository.resendVerificationEmail();

        verify(mockApiClient.post('/api/auth/resend-verification')).called(1);
      });

      test('throws exception when resend fails', () async {
        when(
          mockApiClient.post('/api/auth/resend-verification'),
        ).thenThrow(Exception('API Error'));

        expect(
          () => authRepository.resendVerificationEmail(),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Failed to resend verification email'),
            ),
          ),
        );
      });

      test('successfully checks email verification status', () async {
        final statusResponse = {'isVerified': true, 'emailSent': false};

        when(
          mockApiClient.get('/api/auth/email-verification-status'),
        ).thenAnswer((_) async => statusResponse);

        final result = await authRepository.checkEmailVerificationStatus();

        expect(result, statusResponse);
        verify(
          mockApiClient.get('/api/auth/email-verification-status'),
        ).called(1);
      });

      test('throws exception when status check fails', () async {
        when(
          mockApiClient.get('/api/auth/email-verification-status'),
        ).thenThrow(Exception('API Error'));

        expect(
          () => authRepository.checkEmailVerificationStatus(),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Failed to check status'),
            ),
          ),
        );
      });
    });

    group('profile management', () {
      test('successfully updates profile', () async {
        final updatedUser = User(
          id: '1',
          name: 'Updated Name',
          email: 'updated@example.com',
        );

        await storeSession(user: testUser);

        when(
          mockApiClient.put(
            '/api/settings/profile',
            data: {'name': 'Updated Name'},
          ),
        ).thenAnswer((_) async => {});

        when(
          mockApiClient.post(
            '/api/settings/email/request-update',
            data: {'newEmail': 'updated@example.com'},
          ),
        ).thenAnswer((_) async => {});

        when(
          mockApiClient.get('/api/users/me/'),
        ).thenAnswer((_) async => updatedUser.toJson());

        final result = await authRepository.updateProfile(
          userId: '1',
          name: 'Updated Name',
          email: 'updated@example.com',
        );

        expect(result.name, 'Updated Name');
        expect(result.email, 'updated@example.com');

        // Verify user data is updated in storage
        expect((await storedSession())?.user?.name, 'Updated Name');

        verify(
          mockApiClient.put('/api/settings/profile', data: anyNamed('data')),
        ).called(1);
        verify(
          mockApiClient.post(
            '/api/settings/email/request-update',
            data: anyNamed('data'),
          ),
        ).called(1);
        verify(mockApiClient.get('/api/users/me/')).called(1);
      });

      test('sends no e-mail change for an unchanged address', () async {
        await storeSession(user: testUser);
        when(
          mockApiClient.put('/api/settings/profile', data: anyNamed('data')),
        ).thenAnswer((_) async => {});
        when(
          mockApiClient.get('/api/users/me/'),
        ).thenAnswer((_) async => testUser.toJson());

        await authRepository.updateProfile(
          userId: '1',
          name: 'New Name',
          email: 'Test@Example.com',
        );

        verifyNever(mockApiClient.post(any, data: anyNamed('data')));
      });

      test(
        'a refused e-mail change saves nothing and keeps its code',
        () async {
          await storeSession(user: testUser);
          when(mockApiClient.post(any, data: anyNamed('data'))).thenThrow(
            const ApiException(
              'Password required',
              statusCode: 400,
              code: 'PASSWORD_REQUIRED',
            ),
          );

          await expectLater(
            authRepository.updateProfile(
              userId: '1',
              name: 'New Name',
              email: 'new@example.com',
            ),
            throwsA(
              isA<ApiException>().having(
                (e) => e.code,
                'code',
                'PASSWORD_REQUIRED',
              ),
            ),
          );
          verifyNever(mockApiClient.put(any, data: anyNamed('data')));
        },
      );

      test('updates profile with partial data', () async {
        when(
          mockApiClient.put(
            '/api/settings/profile',
            data: {'name': 'New Name'},
          ),
        ).thenAnswer((_) async => {});
        when(
          mockApiClient.get('/api/users/me/'),
        ).thenAnswer((_) async => testUser.toJson());

        await authRepository.updateProfile(userId: '1', name: 'New Name');

        verify(
          mockApiClient.put(
            '/api/settings/profile',
            data: {'name': 'New Name'},
          ),
        ).called(1);
        verifyNever(
          mockApiClient.post(
            '/api/settings/email/request-update',
            data: anyNamed('data'),
          ),
        );
      });

      test('updates optional bio and birthdate fields', () async {
        final birthdate = DateTime.utc(1991, 5, 6);
        final updatedUser = User(
          id: '1',
          name: 'Test User',
          email: 'test@example.com',
          bio: 'Updated bio',
          birthdate: birthdate,
        );
        when(
          mockApiClient.put(
            '/api/settings/profile',
            data: {
              'bio': 'Updated bio',
              'birthdate': birthdate.toIso8601String(),
            },
          ),
        ).thenAnswer((_) async => {});
        when(
          mockApiClient.get('/api/users/me/'),
        ).thenAnswer((_) async => updatedUser.toJson());

        final result = await authRepository.updateProfile(
          userId: '1',
          bio: 'Updated bio',
          birthdate: birthdate,
        );

        expect(result.bio, 'Updated bio');
        expect(result.birthdate, birthdate);
        verify(
          mockApiClient.put(
            '/api/settings/profile',
            data: {
              'bio': 'Updated bio',
              'birthdate': birthdate.toIso8601String(),
            },
          ),
        ).called(1);
      });

      test('throws exception when profile update fails', () async {
        when(
          mockApiClient.put('/api/settings/profile', data: anyNamed('data')),
        ).thenThrow(Exception('Update failed'));

        expect(
          () => authRepository.updateProfile(userId: '1', name: 'New Name'),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Profile update failed'),
            ),
          ),
        );
      });

      test('successfully uploads profile image', () async {
        final imageBytes = [1, 2, 3];
        final expectedBase64 = base64Encode(imageBytes);

        when(
          mockApiClient.post(
            '/api/users/profile/photo',
            data: anyNamed('data'),
          ),
        ).thenAnswer((_) async => {});
        when(
          mockApiClient.get('/api/users/me/'),
        ).thenAnswer((_) async => testUser.toJson());

        final result = await authRepository.uploadProfileImage(
          userId: '1',
          imageBase64: expectedBase64,
        );

        expect(result.id, testUser.id);
        verify(
          mockApiClient.post(
            '/api/users/profile/photo',
            data: argThat(
              equals({'imageBase64': expectedBase64}),
              named: 'data',
            ),
          ),
        ).called(1);
        verify(mockApiClient.get('/api/users/me/')).called(1);
      });

      test('throws exception when image upload fails', () async {
        final imageBase64 = base64Encode([1, 2, 3]);

        when(
          mockApiClient.post(
            '/api/users/profile/photo',
            data: anyNamed('data'),
          ),
        ).thenThrow(Exception('Upload failed'));

        expect(
          () => authRepository.uploadProfileImage(
            userId: '1',
            imageBase64: imageBase64,
          ),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Profile image upload failed'),
            ),
          ),
        );
      });

      test('rejects empty profile image data without calling API', () async {
        expect(
          () =>
              authRepository.uploadProfileImage(userId: '1', imageBase64: '  '),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('No profile image data provided'),
            ),
          ),
        );

        verifyNever(
          mockApiClient.post(
            '/api/users/profile/photo',
            data: anyNamed('data'),
          ),
        );
        verifyNever(mockApiClient.get('/api/users/me/'));
      });
    });

    group('account deletion', () {
      test('successfully deletes account', () async {
        await storeSession(user: testUser);

        when(
          mockApiClient.delete('/api/settings/account', data: anyNamed('data')),
        ).thenAnswer(
          (_) async => {
            'message': 'Account deleted',
            'activeStoreSubscriptions': ['APPLE'],
          },
        );

        expect(await authRepository.deleteAccount('1'), ['APPLE']);

        // Verify user data is cleared
        expect(await storedSession(), isNull);

        verify(
          mockApiClient.delete('/api/settings/account', data: {}),
        ).called(1);
      });

      test('sends password when provided', () async {
        when(
          mockApiClient.delete('/api/settings/account', data: anyNamed('data')),
        ).thenAnswer((_) async => {});

        await authRepository.deleteAccount('1', password: 'password123');

        verify(
          mockApiClient.delete(
            '/api/settings/account',
            data: {'password': 'password123'},
          ),
        ).called(1);
      });

      test('stays signed in when nothing was deleted', () async {
        await storeSession(user: testUser);
        when(
          mockApiClient.delete('/api/settings/account', data: anyNamed('data')),
        ).thenThrow(const ApiException('Try again later', statusCode: 503));

        await expectLater(
          authRepository.deleteAccount('1'),
          throwsA(isA<ApiException>()),
        );
        expect(await storedSession(), isNotNull);
      });

      test('throws exception when account deletion fails', () async {
        when(
          mockApiClient.delete('/api/settings/account', data: anyNamed('data')),
        ).thenThrow(Exception('Deletion failed'));

        expect(
          () => authRepository.deleteAccount('1'),
          throwsA(
            isA<Exception>().having(
              (e) => e.toString(),
              'message',
              contains('Account deletion failed'),
            ),
          ),
        );
      });
    });
  });
}

class _CloseTrackingClient extends http.BaseClient {
  _CloseTrackingClient([this._handler]);

  final Future<http.Response> Function(http.BaseRequest request)? _handler;
  bool closed = false;

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final response = _handler == null
        ? http.Response('', 200)
        : await _handler(request);
    return http.StreamedResponse(
      Stream.value(response.bodyBytes),
      response.statusCode,
      contentLength: response.contentLength,
      request: request,
      headers: response.headers,
      isRedirect: response.isRedirect,
      persistentConnection: response.persistentConnection,
      reasonPhrase: response.reasonPhrase,
    );
  }

  @override
  void close() {
    closed = true;
    super.close();
  }
}
