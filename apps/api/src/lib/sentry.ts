import * as Sentry from '@sentry/node';
import type { NextFunction, Request, Response } from 'express';
import { redactUrl } from '../utils/redactUrl';
import { getRequestId } from './requestContext';

const MAX_STRING_LENGTH = 2000;

let sentryInitialized = false;

type RequestErrorDetails = {
  code?: string;
  reason: string;
};

function trimString(value: string): string {
  return value.length > MAX_STRING_LENGTH
    ? `${value.slice(0, MAX_STRING_LENGTH)}...`
    : value;
}

/** Error texts of providers and the database repeat what a user typed. */
function scrubText(value: string): string {
  return trimString(redactUrl(value)
    .replace(/[^\s@"'<>(),:;=/]+@[^\s@"'<>(),:;/]+\.[a-z]{2,}/gi, '[email]')
    .replace(/\beyJ[\w-]+(\.[\w-]*){0,2}/g, '[token]')
    .replace(/\+\d[\d\s().-]{6,}\d/g, '[phone]'));
}

const withoutQuery = (url: string): string => redactUrl(url).replace(/[?#].*$/s, '');

/**
 * The last step before a report leaves the server. The SDK adds the request with its body and headers, and
 * breadcrumbs with the addresses of other requests, by itself. An error report needs neither.
 */
export function scrubEvent(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  const { user: _user, request, breadcrumbs, ...rest } = event;

  return {
    ...rest,
    ...(event.message ? { message: scrubText(event.message) } : {}),
    ...(request ? { request: { method: request.method, url: request.url && withoutQuery(request.url) } } : {}),
    ...(event.exception?.values
      ? {
          exception: {
            values: event.exception.values.map((entry) => ({
              ...entry,
              ...(entry.value ? { value: scrubText(entry.value) } : {}),
            })),
          },
        }
      : {}),
    ...(breadcrumbs
      ? {
          breadcrumbs: breadcrumbs.map(({ data, message, ...entry }) => ({
            ...entry,
            ...(message ? { message: scrubText(message) } : {}),
            ...(typeof data?.url === 'string'
              ? { data: { method: data['http.method'], status_code: data.status_code, url: withoutQuery(data.url) } }
              : {}),
          })),
        }
      : {}),
  };
}

function getSentryDsn(): string {
  return process.env.SENTRY_DSN?.trim() ?? '';
}

function isSentryEnabled(): boolean {
  return Boolean(getSentryDsn());
}

function getRequestUrl(req: Request): string {
  const url = withoutQuery(req.originalUrl);
  const host = req.get('host');
  if (!host) {
    return url;
  }

  return `${req.protocol}://${host}${url}`;
}

function getRoutePattern(req: Request): string {
  if (typeof req.route?.path === 'string') {
    return req.route.path;
  }

  return redactUrl(req.path || req.originalUrl);
}

function extractFailureReason(responseBody: unknown, fallback: string): string {
  if (typeof responseBody === 'string') {
    const value = responseBody.trim();
    return value ? trimString(value) : fallback;
  }

  if (responseBody && typeof responseBody === 'object') {
    for (const key of ['error', 'message', 'title', 'detail']) {
      const value = (responseBody as Record<string, unknown>)[key];
      if (typeof value === 'string' && value.trim()) {
        return trimString(value.trim());
      }
    }
  }

  return fallback;
}

function setRequestScope(scope: Sentry.Scope, req: Request, statusCode: number): void {
  scope.setTag('http.method', req.method);
  scope.setTag('http.route', getRoutePattern(req));
  scope.setTag('http.status_code', String(statusCode));
  const requestId = getRequestId();
  if (requestId) {
    scope.setTag('request_id', requestId);
  }
  // No address, headers, query or body: the request ID leads to the log lines.
  scope.setContext('request', {
    method: req.method,
    url: getRequestUrl(req),
  });
}

function captureWithScope(
  req: Request,
  statusCode: number,
  details: RequestErrorDetails,
  callback: () => void,
): void {
  if (!isSentryEnabled()) {
    return;
  }

  Sentry.withScope((scope) => {
    setRequestScope(scope, req, statusCode);
    scope.setLevel(statusCode >= 500 ? 'error' : 'warning');
    scope.setFingerprint([
      req.method,
      getRoutePattern(req),
      String(statusCode),
      details.code ?? scrubText(details.reason),
    ]);
    scope.setContext('response', {
      statusCode,
      reason: scrubText(details.reason),
      code: details.code,
    });
    callback();
  });
}

export function initializeSentry(): void {
  if (sentryInitialized || !isSentryEnabled()) {
    return;
  }

  Sentry.init({
    dsn: getSentryDsn(),
    environment: process.env.NODE_ENV || 'development',
    sendDefaultPii: false,
    beforeSend: scrubEvent,
  });

  sentryInitialized = true;
}

export function sentryResponseTracker(req: Request, res: Response, next: NextFunction): void {
  if (!isSentryEnabled()) {
    next();
    return;
  }

  const originalJson = res.json.bind(res);
  const originalSend = res.send.bind(res);

  res.json = ((body: unknown) => {
    res.locals.sentryResponseBody = body;
    return originalJson(body);
  }) as Response['json'];

  res.send = ((body: unknown) => {
    if (res.locals.sentryResponseBody === undefined) {
      res.locals.sentryResponseBody = body;
    }

    return originalSend(body as Parameters<Response['send']>[0]);
  }) as Response['send'];

  res.on('finish', () => {
    const statusCode = res.statusCode;
    if (statusCode < 400 || res.locals.sentryCaptured) {
      return;
    }

    const reason = extractFailureReason(
      res.locals.sentryResponseBody,
      res.statusMessage || 'Non-success response returned',
    );

    captureWithScope(
      req,
      statusCode,
      {
        reason,
        code: res.locals.sentryErrorCode,
      },
      () => {
        Sentry.captureMessage(
          `HTTP ${statusCode} returned for ${req.method} ${withoutQuery(req.originalUrl)}: ${reason}`,
        );
      },
    );

    res.locals.sentryCaptured = true;
  });

  next();
}

export function captureRequestException(
  req: Request,
  statusCode: number,
  reason: string,
  error: unknown,
  code?: string,
): void {
  captureWithScope(
    req,
    statusCode,
    {
      code,
      reason,
    },
    () => {
      if (error instanceof Error) {
        Sentry.captureException(error);
        return;
      }

      Sentry.captureMessage(
        `Non-error exception for ${req.method} ${withoutQuery(req.originalUrl)}: ${reason}`,
      );
    },
  );
}
