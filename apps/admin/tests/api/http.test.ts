import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/sentry', () => ({
  captureAppError: vi.fn(),
}));

import { captureAppError } from '../../src/sentry';
import { ApiError, getErrorMessage, getMutationErrorMessage, NetworkError, requestJson, resolveApiUrl } from '../../src/api/http';

const fetchMock = vi.fn<typeof fetch>();
const captureAppErrorMock = vi.mocked(captureAppError);

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('requestJson', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    captureAppErrorMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('returns null for empty successful responses', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(requestJson<null>('/api/admin/no-content')).resolves.toBeNull();
  });

  it('returns plain text when a successful response is not JSON', async () => {
    fetchMock.mockResolvedValueOnce(new Response('ok', { status: 200 }));

    await expect(requestJson<string>('/api/admin/health')).resolves.toBe('ok');
  });

  it('throws an ApiError with the backend message and code', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Admin MFA code is invalid', code: 'ADMIN_MFA_INVALID_CODE' }, 403));

    await expect(requestJson('/api/admin/users/user-1', { method: 'PATCH' })).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Admin MFA code is invalid',
      status: 403,
      code: 'ADMIN_MFA_INVALID_CODE',
    });
  });

  it('reports server failures without the search or the response body', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'ada@example.com broke it' }, 500));

    await expect(requestJson('/api/admin/users?search=ada%40example.com')).rejects.toBeInstanceOf(ApiError);
    expect(captureAppErrorMock).toHaveBeenCalledWith(expect.any(ApiError), 'api.http.response', {
      method: 'GET',
      url: '/api/admin/users',
      status: 500,
    });
  });

  it.each([400, 401, 403, 404, 409, 429])('does not report an expected %i answer', async (status) => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'No' }, status));

    await expect(requestJson('/api/admin/users')).rejects.toBeInstanceOf(ApiError);
    expect(captureAppErrorMock).not.toHaveBeenCalled();
  });

  it.each([
    ['30', 'Too many attempts. Try again in 1 minute.'],
    ['601', 'Too many attempts. Try again in 11 minutes.'],
    [null, 'Too many attempts. Please try again later.'],
    ['Wed, 21 Oct 2026 07:28:00 GMT', 'Too many attempts. Please try again later.'],
  ])('explains a rate limit with Retry-After %s', async (retryAfter, message) => {
    fetchMock.mockResolvedValueOnce(
      new Response('Too many requests', { status: 429, headers: retryAfter ? { 'Retry-After': retryAfter } : {} }),
    );

    await expect(requestJson('/api/admin/users')).rejects.toThrow(message);
  });

  it('uses a generic error message when a failed response has no error field', async () => {
    fetchMock.mockResolvedValueOnce(new Response('Forbidden', { status: 403 }));

    await expect(requestJson('/api/admin/users')).rejects.toMatchObject({
      message: 'Request failed',
      status: 403,
      payload: 'Forbidden',
    });
  });

  it('falls back to the generic message when the backend error field is null', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: null }, 500));

    await expect(requestJson('/api/admin/users')).rejects.toMatchObject({
      message: 'Request failed',
      status: 500,
      payload: { error: null },
    });
  });

  it('wraps network errors after reporting request context', async () => {
    const networkError = new TypeError('Failed to fetch');
    const url = new URL('https://example.com/api/admin/users');
    fetchMock.mockRejectedValueOnce(networkError);

    await expect(requestJson(url, { method: 'POST' })).rejects.toMatchObject({ name: 'NetworkError', cause: networkError });
    expect(captureAppErrorMock).toHaveBeenCalledWith(networkError, 'api.http.network', {
      method: 'POST',
      url: 'https://example.com/api/admin/users',
    });
  });
});

describe('API base URL', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps same-origin API paths by default', () => {
    expect(resolveApiUrl('/api/admin/users')).toBe('/api/admin/users');
  });

  it('prefixes API paths with VITE_API_BASE_URL when configured', () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://admin-api.example.com/');

    expect(resolveApiUrl('/api/admin/users')).toBe('https://admin-api.example.com/api/admin/users');
  });

  it('does not rewrite non-API or already absolute requests', () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://admin-api.example.com');
    const url = new URL('https://other.example.com/api/admin/users');

    expect(resolveApiUrl('/assets/app.css')).toBe('/assets/app.css');
    expect(resolveApiUrl('https://other.example.com/api/admin/users')).toBe('https://other.example.com/api/admin/users');
    expect(resolveApiUrl(url)).toBe(url);
  });

  it('uses the resolved API URL when fetching JSON', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://admin-api.example.com');
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(requestJson('/api/admin/users')).resolves.toEqual({ ok: true });

    expect(fetchMock).toHaveBeenCalledWith('https://admin-api.example.com/api/admin/users', undefined);
  });
});

describe('error messages', () => {
  it('uses the fallback only for values that are not errors', () => {
    expect(getErrorMessage(new Error('Broken'), 'Fallback')).toBe('Broken');
    expect(getErrorMessage('Broken', 'Fallback')).toBe('Fallback');
  });

  it.each([new NetworkError(new TypeError('Failed to fetch')), new ApiError('Bad gateway', 502, null), new ApiError('Timeout', 504, null)])(
    'does not claim that a change failed when its result is unknown (%s)',
    (error) => {
      expect(getMutationErrorMessage(error, 'Fallback')).toMatch(/may have been applied/);
    },
  );

  it.each([new ApiError('Insufficient admin permissions', 403, null), new ApiError('Stripe is down', 503, null)])(
    'shows a definite refusal as it is (%s)',
    (error) => {
      expect(getMutationErrorMessage(error, 'Fallback')).toBe(error.message);
    },
  );
});
