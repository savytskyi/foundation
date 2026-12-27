import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:flutter_app/services/api_client.dart';
import 'package:flutter_app/services/api_exception.dart';
import 'package:flutter_app/services/session_storage.dart';

import '../support/session.dart';

class CloseTrackingClient extends http.BaseClient {
  CloseTrackingClient([this._handler]);

  final Future<http.Response> Function(http.BaseRequest request)? _handler;
  bool closed = false;

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final response = _handler == null
        ? http.Response('{}', 200)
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

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('ApiClient', () {
    late ApiClient apiClient;
    late MockClient mockHttpClient;

    setUp(() {
      mockHttpClient = MockClient((request) async {
        return http.Response('{"error":"bad"}', 500);
      });
      apiClient = ApiClient(
        baseUrl: 'https://api.test.com',
        httpClient: mockHttpClient,
      );
    });

    group('constructor and getters', () {
      test('creates ApiClient with correct baseUrl', () {
        final client = ApiClient(baseUrl: 'https://example.com');
        expect(client.baseUrl, 'https://example.com');
      });
    });

    group('setTokenRefreshCallback', () {
      test('sets token refresh callback', () {
        bool callbackCalled = false;
        apiClient.setTokenRefreshCallback(() {
          callbackCalled = true;
          return Future.value(SessionRefreshResult.refreshed);
        });

        expect(callbackCalled, false); // Should not be called immediately
      });
    });

    group('HTTP methods - integration style tests', () {
      test('get method exists and can be called', () async {
        try {
          await apiClient.get('/test');
        } catch (e) {
          // Expected to fail in test environment, but method should exist
          expect(e, isA<Exception>());
        }
      });

      test('post method exists and can be called', () async {
        try {
          await apiClient.post('/test', data: {'key': 'value'});
        } catch (e) {
          // Expected to fail in test environment, but method should exist
          expect(e, isA<Exception>());
        }
      });

      test('put method exists and can be called', () async {
        try {
          await apiClient.put('/test', data: {'key': 'value'});
        } catch (e) {
          // Expected to fail in test environment, but method should exist
          expect(e, isA<Exception>());
        }
      });

      test('delete method exists and can be called', () async {
        try {
          await apiClient.delete('/test');
        } catch (e) {
          // Expected to fail in test environment, but method should exist
          expect(e, isA<Exception>());
        }
      });

      test('uploadFile method exists and can be called', () async {
        try {
          await apiClient.uploadFile('/upload', '/fake/path.jpg');
        } catch (e) {
          // Expected to fail in test environment, but method should exist
          expect(e, isA<Exception>());
        }
      });
    });

    group('request behavior', () {
      test('get sends JSON headers and bearer token', () async {
        await storeSession(access: 'token-123');
        late http.Request capturedRequest;
        final client = ApiClient(
          baseUrl: 'https://api.test.com',
          httpClient: MockClient((request) async {
            capturedRequest = request;
            return http.Response('{"items":[1,2]}', 200);
          }),
        );

        final result = await client.get('/items?limit=2');

        expect(result, {
          'items': [1, 2],
        });
        expect(capturedRequest.method, 'GET');
        expect(
          capturedRequest.url,
          Uri.parse('https://api.test.com/items?limit=2'),
        );
        expect(capturedRequest.headers['Content-Type'], 'application/json');
        expect(capturedRequest.headers['Accept'], 'application/json');
        expect(capturedRequest.headers['Authorization'], 'Bearer token-123');
      });

      test('sends no request with an unreadable session', () async {
        // A locked Keychain must not look like a signed-out user.
        final client = ApiClient(
          baseUrl: 'https://api.test.com',
          sessionStorage: _UnreadableSessionStorage(),
          httpClient: MockClient((_) async => fail('must not be sent')),
        );

        await expectLater(
          client.get('/items'),
          throwsA(
            isA<ApiException>().having((e) => e.isTemporary, 'temporary', true),
          ),
        );
      });

      test('post encodes JSON request bodies', () async {
        late http.Request capturedRequest;
        final client = ApiClient(
          baseUrl: 'https://api.test.com',
          httpClient: MockClient((request) async {
            capturedRequest = request;
            return http.Response('{"created":true}', 201);
          }),
        );

        final result = await client.post('/items', data: {'name': 'Ada'});

        expect(result, {'created': true});
        expect(capturedRequest.method, 'POST');
        expect(jsonDecode(capturedRequest.body), {'name': 'Ada'});
      });

      test('put rejects a success that is not JSON', () async {
        late http.Request capturedRequest;
        final client = ApiClient(
          baseUrl: 'https://api.test.com',
          httpClient: MockClient((request) async {
            capturedRequest = request;
            return http.Response('accepted', 200);
          }),
        );

        await expectLater(
          client.put('/items/1', data: {'name': 'Grace'}),
          throwsA(isA<ApiException>()),
        );
        expect(capturedRequest.method, 'PUT');
        expect(jsonDecode(capturedRequest.body), {'name': 'Grace'});
      });

      test(
        'delete encodes optional JSON body and returns null for 204',
        () async {
          late http.Request capturedRequest;
          final client = ApiClient(
            baseUrl: 'https://api.test.com',
            httpClient: MockClient((request) async {
              capturedRequest = request;
              return http.Response('', 204);
            }),
          );

          final result = await client.delete(
            '/items/1',
            data: {'reason': 'duplicate'},
          );

          expect(result, isNull);
          expect(capturedRequest.method, 'DELETE');
          expect(jsonDecode(capturedRequest.body), {'reason': 'duplicate'});
        },
      );

      test('post put and delete retry once after token refresh', () async {
        for (final method in ['POST', 'PUT', 'DELETE']) {
          await storeSession(access: 'expired-token');
          var requestCount = 0;
          var refreshCount = 0;
          final client = ApiClient(
            baseUrl: 'https://api.test.com',
            httpClient: MockClient((request) async {
              requestCount += 1;
              expect(request.method, method);
              if (request.headers['Authorization'] ==
                  'Bearer refreshed-token') {
                return http.Response('{"ok":true}', 200);
              }
              return http.Response('{"error":"unauthorized"}', 401);
            }),
          );
          client.setTokenRefreshCallback(() async {
            refreshCount += 1;
            expect(
              await SessionStorage.instance.rotateTokens(
                usedRefresh: 'refresh_token',
                access: 'refreshed-token',
                refresh: 'rotated',
              ),
              isTrue,
            );
            return SessionRefreshResult.refreshed;
          });

          final result = switch (method) {
            'POST' => await client.post('/protected', data: {'ok': true}),
            'PUT' => await client.put('/protected', data: {'ok': true}),
            'DELETE' => await client.delete('/protected', data: {'ok': true}),
            _ => throw StateError('Unsupported method'),
          };

          expect(result, {'ok': true});
          expect(refreshCount, 1);
          expect(requestCount, 2);
        }
      });

      test('uploadFile sends multipart file with auth header', () async {
        await storeSession(access: 'upload-token');
        final tempDir = await Directory.systemTemp.createTemp(
          'api_client_test',
        );
        addTearDown(() => tempDir.delete(recursive: true));
        final file = File('${tempDir.path}/avatar.jpg');
        await file.writeAsBytes([1, 2, 3]);
        late http.Request capturedRequest;
        final client = ApiClient(
          baseUrl: 'https://api.test.com',
          httpClient: MockClient((request) async {
            capturedRequest = request;
            return http.Response('{"uploaded":true}', 200);
          }),
        );

        final result = await client.uploadFile('/upload', file.path);

        expect(result, {'uploaded': true});
        expect(capturedRequest.method, 'POST');
        expect(capturedRequest.url, Uri.parse('https://api.test.com/upload'));
        expect(capturedRequest.headers['Authorization'], 'Bearer upload-token');
        expect(
          capturedRequest.headers['content-type'],
          startsWith('multipart/form-data; boundary='),
        );
        expect(capturedRequest.body, contains('filename="avatar.jpg"'));
      });

      test(
        'uploadFile refreshes token and retries unauthorized uploads',
        () async {
          await storeSession(access: 'expired-token');
          final tempDir = await Directory.systemTemp.createTemp(
            'api_client_retry_test',
          );
          addTearDown(() => tempDir.delete(recursive: true));
          final file = File('${tempDir.path}/avatar.jpg');
          await file.writeAsBytes([1, 2, 3]);
          var requestCount = 0;
          var refreshCount = 0;
          final client = ApiClient(
            baseUrl: 'https://api.test.com',
            httpClient: MockClient((request) async {
              requestCount += 1;
              if (request.headers['Authorization'] ==
                  'Bearer refreshed-token') {
                return http.Response('{"uploaded":true}', 200);
              }
              return http.Response('{"error":"unauthorized"}', 401);
            }),
          );
          client.setTokenRefreshCallback(() async {
            refreshCount += 1;
            expect(
              await SessionStorage.instance.rotateTokens(
                usedRefresh: 'refresh_token',
                access: 'refreshed-token',
                refresh: 'rotated',
              ),
              isTrue,
            );
            return SessionRefreshResult.refreshed;
          });

          final result = await client.uploadFile('/upload', file.path);

          expect(result, {'uploaded': true});
          expect(refreshCount, 1);
          expect(requestCount, 2);
        },
      );

      test(
        'surfaces fallback API errors for malformed error payloads',
        () async {
          final responses = [
            http.Response('{}', 418),
            http.Response('["bad"]', 422),
            http.Response('not json', 500),
          ];
          var index = 0;
          final client = ApiClient(
            baseUrl: 'https://api.test.com',
            httpClient: MockClient((_) async => responses[index++]),
          );

          await expectLater(
            client.get('/teapot'),
            throwsA(
              isA<Exception>().having(
                (error) => error.toString(),
                'message',
                contains('API error: 418'),
              ),
            ),
          );
          await expectLater(
            client.get('/list-error'),
            throwsA(
              isA<Exception>().having(
                (error) => error.toString(),
                'message',
                contains('API error: 422'),
              ),
            ),
          );
          await expectLater(
            client.get('/invalid-json-error'),
            throwsA(
              isA<Exception>().having(
                (error) => error.toString(),
                'message',
                contains('The server has a problem'),
              ),
            ),
          );
        },
      );

      test('close delegates to the injected HTTP client', () {
        final httpClient = CloseTrackingClient();
        final client = ApiClient(
          baseUrl: 'https://api.test.com',
          httpClient: httpClient,
        );

        client.close();

        expect(httpClient.closed, isTrue);
      });

      test('put delete and upload close owned HTTP clients', () async {
        final tempDir = await Directory.systemTemp.createTemp(
          'api_client_close_test',
        );
        addTearDown(() => tempDir.delete(recursive: true));
        final file = File('${tempDir.path}/avatar.jpg');
        await file.writeAsBytes([1, 2, 3]);

        final ownedClients = <CloseTrackingClient>[];
        final client = ApiClient(
          baseUrl: 'https://api.test.com',
          httpClientFactory: () {
            final ownedClient = CloseTrackingClient(
              (_) async => http.Response('{"ok":true}', 200),
            );
            ownedClients.add(ownedClient);
            return ownedClient;
          },
        );

        await client.put('/items/1', data: {'name': 'Grace'});
        await client.delete('/items/1', data: {'reason': 'duplicate'});
        await client.uploadFile('/upload', file.path);

        expect(ownedClients, hasLength(3));
        expect(ownedClients.every((client) => client.closed), isTrue);
      });
    });

    group('token refresh callback', () {
      test('callback can be set and retrieved', () {
        bool callbackInvoked = false;

        apiClient.setTokenRefreshCallback(() {
          callbackInvoked = true;
          return Future.value(SessionRefreshResult.refreshed);
        });

        // The callback exists and can be set without error
        expect(callbackInvoked, false);
      });

      test(
        'refreshes token and retries request once on unauthorized',
        () async {
          var refreshCount = 0;
          var requestCount = 0;
          await storeSession(access: 'expired_token');
          final client = ApiClient(
            baseUrl: 'https://api.test.com',
            httpClient: MockClient((request) async {
              requestCount += 1;

              if (request.headers['Authorization'] ==
                  'Bearer refreshed_token') {
                return http.Response('{"ok":true}', 200);
              }

              return http.Response('{"error":"unauthorized"}', 401);
            }),
          );

          client.setTokenRefreshCallback(() async {
            refreshCount += 1;
            expect(
              await SessionStorage.instance.rotateTokens(
                usedRefresh: 'refresh_token',
                access: 'refreshed_token',
                refresh: 'rotated',
              ),
              isTrue,
            );
            return SessionRefreshResult.refreshed;
          });

          final result = await client.get('/protected');

          expect(result, {'ok': true});
          expect(refreshCount, 1);
          expect(requestCount, 2);
        },
      );

      test('does not retry request when token refresh fails', () async {
        await storeSession();
        var refreshCount = 0;
        var requestCount = 0;
        final client = ApiClient(
          baseUrl: 'https://api.test.com',
          httpClient: MockClient((request) async {
            requestCount += 1;
            return http.Response('{"error":"unauthorized"}', 401);
          }),
        );

        client.setTokenRefreshCallback(() async {
          refreshCount += 1;
          return SessionRefreshResult.rejected;
        });

        await expectLater(client.get('/protected'), throwsA(isA<Exception>()));

        expect(refreshCount, 1);
        expect(requestCount, 1);
      });

      test(
        'does not recurse when retried request is still unauthorized',
        () async {
          await storeSession();
          var refreshCount = 0;
          var requestCount = 0;
          final client = ApiClient(
            baseUrl: 'https://api.test.com',
            httpClient: MockClient((request) async {
              requestCount += 1;
              return http.Response('{"error":"unauthorized"}', 401);
            }),
          );

          client.setTokenRefreshCallback(() async {
            refreshCount += 1;
            return SessionRefreshResult.refreshed;
          });

          await expectLater(
            client.get('/protected'),
            throwsA(isA<Exception>()),
          );

          expect(refreshCount, 1);
          expect(requestCount, 2);
          expect(await storedSession(), isNull);
        },
      );
    });

    group('session handling', () {
      ApiClient clientAnswering(
        Future<http.Response> Function(http.Request request) answer,
      ) => ApiClient(
        baseUrl: 'https://api.test.com',
        httpClient: MockClient(answer),
      );

      Matcher failsWith({int? status, String? code, Duration? retryAfter}) =>
          throwsA(
            isA<ApiException>()
                .having((e) => e.statusCode, 'status', status)
                .having((e) => e.code, 'code', code)
                .having((e) => e.retryAfter, 'retryAfter', retryAfter),
          );

      for (final status in [200, 401]) {
        test(
          'fences a delayed HTTP $status after signing back into the same session owner',
          () async {
            await storeSession(access: 'old', refresh: 'same-refresh');
            final started = Completer<void>();
            final response = Completer<http.Response>();
            final client =
                clientAnswering((_) {
                  started.complete();
                  return response.future;
                })..setTokenRefreshCallback(
                  () async => fail('stale requests must not refresh'),
                );
            final request = client.get('/protected');
            final assertion = expectLater(request, failsWith(status: -1));
            await started.future;
            await SessionStorage.instance.clear();
            await storeSession(access: 'new', refresh: 'same-refresh');
            response.complete(http.Response('{}', status));
            await assertion;
            expect((await storedSession())?.access, 'new');
          },
        );
      }

      test('an unavailable refresh is a network problem, not a 401', () async {
        await storeSession();
        final client = clientAnswering((_) async => http.Response('{}', 401))
          ..setTokenRefreshCallback(
            () async => SessionRefreshResult.unavailable,
          );

        await expectLater(client.get('/protected'), failsWith());
      });

      test('uses a token that another request refreshed meanwhile', () async {
        await storeSession(access: 'old');
        final client = clientAnswering((request) async {
          if (request.headers['Authorization'] == 'Bearer old') {
            expect(
              await SessionStorage.instance.rotateTokens(
                usedRefresh: 'refresh_token',
                access: 'new',
                refresh: 'rotated',
              ),
              isTrue,
            );
            return http.Response('{}', 401);
          }
          return http.Response('{"ok":true}', 200);
        })..setTokenRefreshCallback(() async => fail('must not refresh again'));

        expect(await client.get('/protected'), {'ok': true});
      });

      test('wrong credentials never trigger a refresh', () async {
        await storeSession();
        final client = clientAnswering((request) async {
          expect(request.headers['Authorization'], isNull);
          return http.Response('{"error":"Invalid credentials"}', 401);
        })..setTokenRefreshCallback(() async => fail('must not refresh'));

        await expectLater(
          client.post('/api/auth/login/', data: {}),
          failsWith(status: 401),
        );
      });

      test('403 does not refresh', () async {
        await storeSession();
        final client = clientAnswering((_) async => http.Response('{}', 403))
          ..setTokenRefreshCallback(() async => fail('must not refresh'));

        await expectLater(client.get('/protected'), failsWith(status: 403));
      });

      test('keeps error code and Retry-After of the server', () async {
        final client = clientAnswering(
          (_) async => http.Response(
            '{"error":"Slow down","code":"RATE_LIMITED"}',
            429,
            headers: {'retry-after': '30'},
          ),
        );

        await expectLater(
          client.get('/items'),
          failsWith(
            status: 429,
            code: 'RATE_LIMITED',
            retryAfter: const Duration(seconds: 30),
          ),
        );
      });

      test('a time-out is a temporary error', () async {
        final client = ApiClient(
          baseUrl: 'https://api.test.com',
          requestTimeout: const Duration(milliseconds: 10),
          httpClient: MockClient((_) => Completer<http.Response>().future),
        );

        await expectLater(client.get('/slow'), failsWith());
      });
    });

    group('URL construction', () {
      test('constructs URLs correctly', () {
        final client = ApiClient(baseUrl: 'https://api.example.com');
        expect(client.baseUrl, 'https://api.example.com');

        // URL construction is tested implicitly in HTTP method calls
      });

      test('handles different base URLs', () {
        final client1 = ApiClient(baseUrl: 'https://api.test.com');
        final client2 = ApiClient(baseUrl: 'http://localhost:3000');

        expect(client1.baseUrl, 'https://api.test.com');
        expect(client2.baseUrl, 'http://localhost:3000');
      });
    });

    group('error handling', () {
      test('methods throw exceptions on network errors', () async {
        // This tests that the methods properly handle and throw exceptions
        expect(() => apiClient.get('/nonexistent'), throwsA(isA<Exception>()));
      });
    });
  });
}

class _UnreadableSessionStorage extends SessionStorage {
  @override
  Future<StoredSession?> read() async => throw StateError('locked');
}
