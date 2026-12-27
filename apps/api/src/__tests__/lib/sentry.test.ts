import { jest } from '@jest/globals';
import type { NextFunction, Request, Response } from 'express';

type MockScope = {
  setTag: jest.Mock;
  setContext: jest.Mock;
  setLevel: jest.Mock;
  setFingerprint: jest.Mock;
};

type MockSentryModule = {
  init: jest.Mock;
  withScope: jest.Mock;
  captureMessage: jest.Mock;
  captureException: jest.Mock;
};

function createMockScope(): MockScope {
  return {
    setTag: jest.fn(),
    setContext: jest.fn(),
    setLevel: jest.fn(),
    setFingerprint: jest.fn(),
  };
}

async function loadSentryModule() {
  const scope = createMockScope();
  const sentryMock: MockSentryModule = {
    init: jest.fn(),
    withScope: jest.fn((callback: (scope: MockScope) => void) => callback(scope)),
    captureMessage: jest.fn(),
    captureException: jest.fn(),
  };

  jest.resetModules();
  jest.doMock('@sentry/node', () => sentryMock);

  const sentryModule = await import('../../lib/sentry');

  return {
    scope,
    sentryMock,
    ...sentryModule,
  };
}

function createRequest(overrides: Partial<Request> = {}): Request {
  return {
    method: 'POST',
    protocol: 'https',
    originalUrl: '/users/123?expand=1',
    path: '/users/123',
    ip: '127.0.0.1',
    params: {
      userId: '123',
      apiKey: 'key_123',
    },
    query: {
      search: 'term',
      page: 2,
      enabled: true,
    },
    body: {},
    headers: {
      authorization: 'Bearer secret-token',
      cookie: 'session=abc',
      'x-request-id': 'req_123',
    },
    route: {
      path: '/users/:userId',
    } as any,
    get: jest.fn((header: string) => (header.toLowerCase() === 'host' ? 'api.example.com' : undefined)),
    ...overrides,
  } as Request;
}

function createResponse(overrides: Partial<Response> = {}) {
  const listeners: Record<string, () => void> = {};

  const res: Partial<Response> = {
    locals: {},
    statusCode: 500,
    statusMessage: 'Internal Server Error',
    json: jest.fn(function json(this: Response, _body: unknown) {
      return this;
    }) as any,
    send: jest.fn(function send(this: Response, _body: unknown) {
      return this;
    }) as any,
    on: jest.fn((event: string, callback: () => void) => {
      listeners[event] = callback;
      return res as Response;
    }) as any,
    ...overrides,
  };

  return {
    res: res as Response,
    finish: () => listeners.finish?.(),
  };
}

function getContext(scope: MockScope, name: string): Record<string, unknown> {
  const contextCall = scope.setContext.mock.calls.find(([contextName]) => contextName === name);

  if (!contextCall) {
    throw new Error(`Missing context '${name}'`);
  }

  return contextCall[1] as Record<string, unknown>;
}

describe('sentry helpers', () => {
  beforeEach(() => {
    delete process.env.SENTRY_DSN;
    delete process.env.NODE_ENV;
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.resetModules();
    jest.restoreAllMocks();
  });

  it('initializes Sentry once when configured', async () => {
    process.env.SENTRY_DSN = ' https://dsn.example/123 ';

    const { initializeSentry, sentryMock } = await loadSentryModule();

    initializeSentry();
    initializeSentry();

    expect(sentryMock.init).toHaveBeenCalledTimes(1);
    expect(sentryMock.init).toHaveBeenCalledWith({
      dsn: 'https://dsn.example/123',
      environment: 'development',
      sendDefaultPii: false,
      beforeSend: expect.any(Function),
    });
  });

  it('leaves Sentry disabled when no DSN is configured', async () => {
    const { initializeSentry, sentryResponseTracker, captureRequestException, sentryMock } = await loadSentryModule();
    const req = createRequest();
    const { res, finish } = createResponse();
    const next: NextFunction = jest.fn();

    initializeSentry();
    sentryResponseTracker(req, res, next);
    captureRequestException(req, 500, 'Ignored failure', new Error('boom'));
    finish();

    expect(next).toHaveBeenCalledTimes(1);
    expect(sentryMock.init).not.toHaveBeenCalled();
    expect(sentryMock.withScope).not.toHaveBeenCalled();
    expect(sentryMock.captureMessage).not.toHaveBeenCalled();
    expect(sentryMock.captureException).not.toHaveBeenCalled();
  });

  it('captures failed JSON responses without what the user sent', async () => {
    process.env.SENTRY_DSN = 'https://dsn.example/123';

    const { sentryResponseTracker, sentryMock, scope } = await loadSentryModule();
    const req = createRequest({ body: { password: 'hunter2', email: 'ada@example.com' } });
    const { res, finish } = createResponse({
      statusCode: 422,
      statusMessage: 'Unprocessable Entity',
    });
    const next: NextFunction = jest.fn();

    sentryResponseTracker(req, res, next);
    res.json({ detail: 'ada@example.com is not allowed' });
    finish();

    expect(next).toHaveBeenCalledTimes(1);
    expect(sentryMock.withScope).toHaveBeenCalledTimes(1);
    expect(scope.setTag).toHaveBeenCalledWith('http.method', 'POST');
    expect(scope.setTag).toHaveBeenCalledWith('http.route', '/users/:userId');
    expect(scope.setTag).toHaveBeenCalledWith('http.status_code', '422');
    expect(scope.setLevel).toHaveBeenCalledWith('warning');
    expect(scope.setFingerprint).toHaveBeenCalledWith(['POST', '/users/:userId', '422', '[email] is not allowed']);
    expect(getContext(scope, 'request')).toEqual({ method: 'POST', url: 'https://api.example.com/users/123' });
    expect(getContext(scope, 'response')).toEqual({ statusCode: 422, reason: '[email] is not allowed', code: undefined });
  });

  it('removes personal data that the SDK or an error text adds', async () => {
    const { scrubEvent } = await loadSentryModule();

    const event = scrubEvent({
      type: undefined,
      tags: { request_id: 'req_1' },
      user: { id: 'u1', ip_address: '203.0.113.9' },
      message: `No account for ada.lovelace+x@example.co.uk, +1 (500) 555-0006, eyJhbGciOi.eyJ1c2Vy.c2ln ${'x'.repeat(2100)}`,
      request: {
        method: 'POST',
        url: 'https://api.example.com/api/auth/verify-email?token=one-time',
        data: '{"password":"hunter2"}',
        headers: { authorization: 'Bearer secret' },
        cookies: { session: 'secret' },
        query_string: 'token=one-time',
      },
      exception: { values: [{ type: 'Error', value: 'Duplicate ada@example.com' }, { type: 'Empty' }] },
      breadcrumbs: [
        { category: 'console', message: 'mail to ada@example.com' },
        { category: 'http', data: { url: 'https://p.example/find?email=ada@example.com', status_code: 200, 'http.method': 'GET', 'http.query': 'email=ada@example.com' } },
      ],
    });

    expect(event).toEqual({
      type: undefined,
      tags: { request_id: 'req_1' },
      message: expect.stringMatching(/^No account for \[email\], \[phone\], \[token\] x+\.\.\.$/),
      request: { method: 'POST', url: 'https://api.example.com/api/auth/verify-email' },
      exception: { values: [{ type: 'Error', value: 'Duplicate [email]' }, { type: 'Empty' }] },
      breadcrumbs: [
        { category: 'console', message: 'mail to [email]' },
        { category: 'http', data: { method: 'GET', status_code: 200, url: 'https://p.example/find' } },
      ],
    });
    expect(scrubEvent({ type: undefined, request: { method: 'GET' } })).toEqual({ type: undefined, request: { method: 'GET', url: undefined } });
  });

  it('captures failed send responses once and falls back to the status message', async () => {
    process.env.SENTRY_DSN = 'https://dsn.example/123';

    const { sentryResponseTracker, sentryMock, scope } = await loadSentryModule();
    const req = createRequest({
      method: 'GET',
      originalUrl: '/fallback?mode=raw',
      path: '/fallback',
      route: undefined,
      get: jest.fn().mockReturnValue(undefined),
    });
    const { res, finish } = createResponse({
      statusCode: 500,
      statusMessage: 'Gateway Error',
    });

    sentryResponseTracker(req, res, jest.fn());
    res.send('   ');
    finish();
    finish();

    expect(sentryMock.captureMessage).toHaveBeenCalledTimes(1);
    expect(sentryMock.captureMessage).toHaveBeenCalledWith(
      'HTTP 500 returned for GET /fallback: Gateway Error',
    );
    expect(scope.setFingerprint).toHaveBeenCalledWith([
      'GET',
      '/fallback',
      '500',
      'Gateway Error',
    ]);
    expect(getContext(scope, 'request')).toEqual(expect.objectContaining({
      url: '/fallback',
    }));
    expect((res.locals as Record<string, unknown>).sentryCaptured).toBe(true);
  });

  it('keeps the first response body and falls back to originalUrl/default status text', async () => {
    process.env.SENTRY_DSN = 'https://dsn.example/123';

    const { sentryResponseTracker, sentryMock, scope } = await loadSentryModule();
    const req = createRequest({
      method: 'PUT',
      originalUrl: '/only-original',
      path: '',
      route: undefined,
      get: jest.fn().mockReturnValue(undefined),
    });
    const { res, finish } = createResponse({
      statusCode: 404,
      statusMessage: '',
    });

    sentryResponseTracker(req, res, jest.fn());
    res.json({ errors: ['missing'] });
    res.send('later body');
    finish();

    expect(sentryMock.captureMessage).toHaveBeenCalledWith(
      'HTTP 404 returned for PUT /only-original: Non-success response returned',
    );
    expect(scope.setFingerprint).toHaveBeenCalledWith([
      'PUT',
      '/only-original',
      '404',
      'Non-success response returned',
    ]);
    expect(getContext(scope, 'response')).toEqual({
      statusCode: 404,
      reason: 'Non-success response returned',
      code: undefined,
    });
  });

  it('uses non-empty plain text response bodies as the failure reason', async () => {
    process.env.SENTRY_DSN = 'https://dsn.example/123';

    const { sentryResponseTracker, sentryMock, scope } = await loadSentryModule();
    const req = createRequest({
      method: 'POST',
      originalUrl: '/plain-error',
      path: '/plain-error',
      route: undefined,
    });
    const { res, finish } = createResponse({
      statusCode: 400,
      statusMessage: 'Bad Request',
    });

    sentryResponseTracker(req, res, jest.fn());
    res.send('  raw gateway failure  ');
    finish();

    expect(sentryMock.captureMessage).toHaveBeenCalledWith(
      'HTTP 400 returned for POST /plain-error: raw gateway failure',
    );
    expect(getContext(scope, 'response')).toEqual({
      statusCode: 400,
      reason: 'raw gateway failure',
      code: undefined,
    });
  });

  it('falls back to status text when no response body was recorded', async () => {
    process.env.SENTRY_DSN = 'https://dsn.example/123';

    const { sentryResponseTracker, sentryMock, scope } = await loadSentryModule();
    const req = createRequest({
      method: 'DELETE',
      originalUrl: '/without-body',
      path: '/without-body',
      route: undefined,
    });
    const { res, finish } = createResponse({
      statusCode: 503,
      statusMessage: 'Service Unavailable',
    });

    sentryResponseTracker(req, res, jest.fn());
    finish();

    expect(sentryMock.captureMessage).toHaveBeenCalledWith(
      'HTTP 503 returned for DELETE /without-body: Service Unavailable',
    );
    expect(scope.setLevel).toHaveBeenCalledWith('error');
    expect(getContext(scope, 'response')).toEqual({
      statusCode: 503,
      reason: 'Service Unavailable',
      code: undefined,
    });
  });

  it('does not capture successful responses', async () => {
    process.env.SENTRY_DSN = 'https://dsn.example/123';

    const { sentryResponseTracker, sentryMock } = await loadSentryModule();
    const req = createRequest();
    const { res, finish } = createResponse({
      statusCode: 204,
      statusMessage: 'No Content',
    });

    sentryResponseTracker(req, res, jest.fn());
    res.send('ok');
    finish();

    expect(sentryMock.withScope).not.toHaveBeenCalled();
    expect(sentryMock.captureMessage).not.toHaveBeenCalled();
  });

  it('captures thrown Error instances as Sentry exceptions', async () => {
    process.env.SENTRY_DSN = 'https://dsn.example/123';

    const { captureRequestException, sentryMock, scope } = await loadSentryModule();
    const req = createRequest();
    const error = new Error('Stripe timeout');

    captureRequestException(req, 503, 'Billing provider timeout', error, 'STRIPE_TIMEOUT');

    expect(sentryMock.captureException).toHaveBeenCalledWith(error);
    expect(sentryMock.captureMessage).not.toHaveBeenCalled();
    expect(scope.setLevel).toHaveBeenCalledWith('error');
    expect(scope.setFingerprint).toHaveBeenCalledWith([
      'POST',
      '/users/:userId',
      '503',
      'STRIPE_TIMEOUT',
    ]);
    expect(getContext(scope, 'response')).toEqual({
      statusCode: 503,
      reason: 'Billing provider timeout',
      code: 'STRIPE_TIMEOUT',
    });
  });

  it('captures non-Error exceptions as Sentry messages', async () => {
    process.env.SENTRY_DSN = 'https://dsn.example/123';

    const { captureRequestException, sentryMock, scope } = await loadSentryModule();
    const req = createRequest({
      method: 'PATCH',
      route: undefined,
      path: '/profile',
      originalUrl: '/profile',
    });

    captureRequestException(req, 400, 'Malformed profile payload', { bad: 'input' });

    expect(sentryMock.captureException).not.toHaveBeenCalled();
    expect(sentryMock.captureMessage).toHaveBeenCalledWith(
      'Non-error exception for PATCH /profile: Malformed profile payload',
    );
    expect(scope.setLevel).toHaveBeenCalledWith('warning');
    expect(scope.setFingerprint).toHaveBeenCalledWith([
      'PATCH',
      '/profile',
      '400',
      'Malformed profile payload',
    ]);
  });
});
