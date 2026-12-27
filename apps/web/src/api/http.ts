import { captureAppError } from '../sentry';

export type JsonRequest = <T>(path: string, init?: RequestInit) => Promise<T>;

const DEFAULT_ERROR_MESSAGE = 'Request failed';

export class ApiError extends Error {
  status: number;
  payload: unknown;
  /** Machine-readable reason, where the backend sends one. */
  code: string | undefined;

  constructor(message: string, status: number, payload: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;

    const code = typeof payload === 'object' && payload !== null ? (payload as { code?: unknown }).code : undefined;
    this.code = typeof code === 'string' ? code : undefined;
  }
}

/** A message a person can act on: what the server said, or what went wrong reaching it. */
export function describeError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    const hasServerMessage = error.message !== DEFAULT_ERROR_MESSAGE;

    if (error.status === 429) {
      return hasServerMessage ? error.message : 'Too many requests. Wait a few minutes and try again.';
    }

    if (error.status === 503) {
      if (hasServerMessage && /try again/i.test(error.message)) {
        return error.message;
      }

      return hasServerMessage
        ? `${error.message.replace(/[.\s]+$/, '')}. Please try again in a few minutes.`
        : 'The service is temporarily unavailable. Please try again in a few minutes.';
    }

    return hasServerMessage ? error.message : fallback;
  }

  // fetch() rejects with a TypeError when the request never got an answer.
  if (error instanceof TypeError) {
    return 'Could not reach the server. Check your connection and try again.';
  }

  return error instanceof Error ? error.message : fallback;
}

async function parsePayload(response: Response): Promise<unknown> {
  const text = await response.text();

  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function buildUrl(baseUrl: string, path: string): string {
  if (/^https?:\/\//.test(path)) {
    return path;
  }

  return `${baseUrl}${path}`;
}

export function withJsonHeaders(init: RequestInit = {}, token?: string): RequestInit {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return {
    ...init,
    headers,
  };
}

/**
 * For requests that start, renew or end a session. The API then keeps the refresh token in an HttpOnly
 * cookie. Another website cannot send the header, so it cannot use the cookie.
 */
export function withSessionCookie(init: RequestInit, token?: string): RequestInit {
  const request = withJsonHeaders(init, token);
  (request.headers as Headers).set('X-Session-Transport', 'cookie');
  return { ...request, credentials: 'include' };
}

export function createJsonRequest(baseUrl = ''): JsonRequest {
  return async <T,>(path: string, init?: RequestInit): Promise<T> => {
    const method = init?.method ?? 'GET';
    const url = buildUrl(baseUrl, path);

    let response: Response;

    try {
      response = await fetch(url, init);
    } catch (error) {
      // A cancelled request is a decision of this app, not a failure.
      if (!init?.signal?.aborted) {
        captureAppError(error, 'api.http.network', { method, url });
      }
      throw error;
    }

    const payload = await parsePayload(response);

    if (!response.ok) {
      const message =
        typeof payload === 'object' && payload !== null && 'error' in payload
          ? String((payload as { error?: unknown }).error ?? DEFAULT_ERROR_MESSAGE)
          : DEFAULT_ERROR_MESSAGE;

      const error = new ApiError(message, response.status, payload);

      // An expired access token or a mistyped password is everyday business.
      if (response.status !== 401) {
        // Without the answer itself: it repeats what the user typed.
        captureAppError(error, 'api.http.response', { method, url, status: response.status, code: error.code ?? '' });
      }

      throw error;
    }

    return payload as T;
  };
}
