import { captureAppError } from '../sentry';

export class ApiError extends Error {
  status: number;
  payload: unknown;
  /** Machine-readable reason. Branch on this or on the status, never on the message. */
  code: string | null;

  constructor(message: string, status: number, payload: unknown, code: string | null = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
    this.code = code;
  }
}

/** The request got no answer, so nobody knows whether the server handled it. */
export class NetworkError extends Error {
  constructor(cause: unknown) {
    super('Could not reach the server. Check your connection and try again.', { cause });
    this.name = 'NetworkError';
  }
}

export function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** No answer from the backend itself, so a change may or may not have been applied. */
export function isResultUnknown(error: unknown): boolean {
  return error instanceof NetworkError || (error instanceof ApiError && error.status >= 502 && error.status !== 503);
}

export function hasErrorCode(error: unknown, code: string): boolean {
  return error instanceof ApiError && error.code === code;
}

export function getMutationErrorMessage(error: unknown, fallback: string): string {
  if (isResultUnknown(error)) {
    return 'The server did not confirm this change, so it may have been applied. Reload the page and check before trying again.';
  }

  if (hasErrorCode(error, 'ADMIN_MFA_INVALID_CODE')) {
    return 'The authenticator code is wrong or has expired. Nothing was changed. Enter a new code and try again.';
  }

  return getErrorMessage(error, fallback);
}

export function resolveApiUrl(input: RequestInfo | URL): RequestInfo | URL {
  if (typeof input !== 'string' || !input.startsWith('/api/')) {
    return input;
  }

  const apiBaseUrl = import.meta.env.VITE_API_BASE_URL?.trim() ?? '';

  return `${apiBaseUrl.replace(/\/+$/, '')}${input}`;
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

function readString(payload: unknown, key: 'error' | 'code'): string | null {
  const value = typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>)[key] : null;
  return typeof value === 'string' && value ? value : null;
}

function rateLimitMessage(retryAfter: string | null): string {
  const seconds = Number(retryAfter);

  if (!retryAfter || !Number.isFinite(seconds)) {
    return 'Too many attempts. Please try again later.';
  }

  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `Too many attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

export async function requestJson<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  // Searches contain names, emails and phone numbers: keep them out of error reports.
  const reportContext = { method: init?.method ?? 'GET', url: String(input).split('?')[0] };

  let response: Response;
  let payload: unknown;

  try {
    response = await fetch(resolveApiUrl(input), init);
    payload = await parsePayload(response);
  } catch (error) {
    captureAppError(error, 'api.http.network', reportContext);
    throw new NetworkError(error);
  }

  if (!response.ok) {
    const message =
      response.status === 429
        ? rateLimitMessage(response.headers.get('Retry-After'))
        : readString(payload, 'error') ?? 'Request failed';
    const error = new ApiError(message, response.status, payload, readString(payload, 'code'));

    // 4xx answers (expired session, wrong code, missing role) are part of normal use.
    if (response.status >= 500) {
      captureAppError(error, 'api.http.response', { ...reportContext, status: response.status });
    }

    throw error;
  }

  return payload as T;
}
