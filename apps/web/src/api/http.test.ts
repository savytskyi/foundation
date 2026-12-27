import { describe, expect, test, vi } from 'vitest';

const { captureAppErrorMock } = vi.hoisted(() => ({
  captureAppErrorMock: vi.fn(),
}));

vi.mock('../sentry', () => ({
  captureAppError: (...args: unknown[]) => captureAppErrorMock(...args),
}));

import { ApiError, createJsonRequest, describeError, withJsonHeaders } from './http';

describe('http helpers', () => {
  test('creates JSON requests and parses JSON payloads', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const request = createJsonRequest('https://api.example.com');
    await expect(request<{ ok: boolean }>('/status')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith('https://api.example.com/status', undefined);
  });

  test('supports text responses and absolute urls', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('plain text', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const request = createJsonRequest('https://api.example.com');
    await expect(request<string>('https://other.example.com/health')).resolves.toBe('plain text');
    expect(fetchMock).toHaveBeenCalledWith('https://other.example.com/health', undefined);
  });

  test('returns null for successful empty responses', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    const request = createJsonRequest('https://api.example.com');
    await expect(request<null>('/empty')).resolves.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith('https://api.example.com/empty', undefined);
  });

  test('throws ApiError with backend error messages', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'Invalid token' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const request = createJsonRequest();
    await expect(request('/broken')).rejects.toEqual(
      expect.objectContaining<Partial<ApiError>>({
        name: 'ApiError',
        message: 'Invalid token',
        status: 401,
      }),
    );
  });

  test('uses fallback messages for failed responses without backend error strings', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: null }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(new Response('plain failure', { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);

    const request = createJsonRequest();
    await expect(request('/missing-error')).rejects.toEqual(
      expect.objectContaining<Partial<ApiError>>({
        message: 'Request failed',
        status: 500,
      }),
    );
    await expect(request('/plain-error')).rejects.toEqual(
      expect.objectContaining<Partial<ApiError>>({
        message: 'Request failed',
        status: 503,
      }),
    );
  });

  test('captures and rethrows network failures', async () => {
    const networkError = new Error('Network down');
    const fetchMock = vi.fn().mockRejectedValue(networkError);
    vi.stubGlobal('fetch', fetchMock);

    const request = createJsonRequest('https://api.example.com');
    await expect(request('/status', { method: 'POST' })).rejects.toBe(networkError);
    expect(captureAppErrorMock).toHaveBeenCalledWith(networkError, 'api.http.network', {
      method: 'POST',
      url: 'https://api.example.com/status',
    });
  });

  test('does not report cancelled requests and refused sign-ins as errors', async () => {
    captureAppErrorMock.mockClear();
    const controller = new AbortController();
    controller.abort();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'))
        .mockResolvedValueOnce(new Response('{"error":"Wrong password"}', { status: 401 }))
        .mockResolvedValueOnce(new Response('{"error":"Broken"}', { status: 500 })),
    );
    const request = createJsonRequest();

    await expect(request('/x', { signal: controller.signal })).rejects.toThrow('Aborted');
    await expect(request('/x')).rejects.toThrow('Wrong password');
    expect(captureAppErrorMock).not.toHaveBeenCalled();

    await expect(request('/x')).rejects.toThrow('Broken');
    expect(captureAppErrorMock).toHaveBeenCalledTimes(1);
  });

  test('adds JSON headers and preserves form data semantics', () => {
    const jsonInit = withJsonHeaders({ method: 'POST', body: JSON.stringify({ ok: true }) }, 'abc');
    const jsonHeaders = jsonInit.headers as Headers;
    expect(jsonHeaders.get('Accept')).toBe('application/json');
    expect(jsonHeaders.get('Authorization')).toBe('Bearer abc');
    expect(jsonHeaders.get('Content-Type')).toBe('application/json');

    const formData = new FormData();
    formData.append('file', new Blob(['hello']), 'hello.txt');
    const formInit = withJsonHeaders({ method: 'POST', body: formData });
    const formHeaders = formInit.headers as Headers;
    expect(formHeaders.get('Accept')).toBe('application/json');
    expect(formHeaders.get('Content-Type')).toBeNull();
  });

  test('describes errors in words a customer can act on', () => {
    expect(describeError(new ApiError('You already own this product', 409, null), 'Fallback')).toBe(
      'You already own this product',
    );
    expect(describeError(new ApiError('Billing could not be cancelled', 503, null), 'Fallback')).toBe(
      'Billing could not be cancelled. Please try again in a few minutes.',
    );
    expect(describeError(new ApiError('Unavailable. Please try again shortly.', 503, null), 'Fallback')).toBe(
      'Unavailable. Please try again shortly.',
    );
    expect(describeError(new ApiError('Request failed', 503, null), 'Fallback')).toMatch(/temporarily unavailable/);
    expect(describeError(new ApiError('Request failed', 429, null), 'Fallback')).toMatch(/Too many requests/);
    expect(describeError(new ApiError('Slow down', 429, null), 'Fallback')).toBe('Slow down');
    expect(describeError(new ApiError('Request failed', 500, null), 'Fallback')).toBe('Fallback');
    expect(describeError(new TypeError('Failed to fetch'), 'Fallback')).toMatch(/Could not reach the server/);
    expect(describeError(new Error('Card declined'), 'Fallback')).toBe('Card declined');
    expect(describeError('nope', 'Fallback')).toBe('Fallback');
  });
});
