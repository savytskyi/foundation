import * as Sentry from '@sentry/node';
import { readEnv } from '../env';
import { scrubEvent } from './scrub';

const MAX_STRING_LENGTH = 2000;
/** The host may freeze the function after the response, so reports are sent before it. */
const FLUSH_TIMEOUT_MS = 2000;

let sentryInitialized = false;

function trimString(value: string): string {
  return value.length > MAX_STRING_LENGTH
    ? `${value.slice(0, MAX_STRING_LENGTH)}...`
    : value;
}

function getSentryDsn(): string {
  return readEnv('SENTRY_DSN') ?? '';
}

function isSentryEnabled(): boolean {
  return Boolean(getSentryDsn());
}

function setRequestContext(scope: Sentry.Scope, request: Request, route: string, statusCode?: number): void {
  scope.setTag('http.method', request.method);
  scope.setTag('http.route', route);

  if (statusCode !== undefined) {
    scope.setTag('http.status_code', String(statusCode));
  }

  // No headers, address or query: they can hold IP addresses and other personal data.
  scope.setContext('request', {
    method: request.method,
    path: new URL(request.url).pathname,
  });
}

async function extractFailureReason(response: Response): Promise<string> {
  try {
    const bodyText = trimString((await response.clone().text()).trim());
    if (!bodyText) {
      return response.statusText || `HTTP ${response.status}`;
    }

    const contentType = String(response.headers.get('content-type'));
    if (contentType.includes('application/json')) {
      const payload = JSON.parse(bodyText) as Record<string, unknown>;
      for (const key of ['error', 'message', 'title', 'detail']) {
        const value = payload[key];
        if (typeof value === 'string' && value.trim()) {
          return trimString(value.trim());
        }
      }
    }

    return bodyText;
  } catch {
    return response.statusText || `HTTP ${response.status}`;
  }
}

export function initializeLandingServerSentry(): void {
  if (sentryInitialized || !isSentryEnabled()) {
    return;
  }

  Sentry.init({
    dsn: getSentryDsn(),
    environment: import.meta.env.DEV ? 'development' : 'production',
    sendDefaultPii: false,
    beforeSend: scrubEvent,
  });

  sentryInitialized = true;
}

export async function captureLandingResponseFailure(
  request: Request,
  route: string,
  response: Response,
): Promise<void> {
  if (!isSentryEnabled()) {
    return;
  }

  initializeLandingServerSentry();
  const reason = await extractFailureReason(response);

  Sentry.withScope((scope) => {
    setRequestContext(scope, request, route, response.status);
    scope.setLevel(response.status >= 500 ? 'error' : 'warning');
    scope.setContext('response', {
      statusCode: response.status,
      reason,
    });
    Sentry.captureMessage(
      `Landing response ${response.status} for ${request.method} ${route}: ${reason}`,
    );
  });
  await Sentry.flush(FLUSH_TIMEOUT_MS);
}

export async function captureLandingServerException(
  request: Request,
  route: string,
  error: unknown,
): Promise<void> {
  if (!isSentryEnabled()) {
    return;
  }

  initializeLandingServerSentry();
  Sentry.withScope((scope) => {
    setRequestContext(scope, request, route);
    scope.setLevel('error');

    if (error instanceof Error) {
      Sentry.captureException(error);
      return;
    }

    Sentry.captureMessage(
      `Non-error exception for ${request.method} ${route}: ${String(error)}`,
    );
  });
  await Sentry.flush(FLUSH_TIMEOUT_MS);
}
