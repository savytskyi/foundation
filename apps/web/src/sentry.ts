import * as Sentry from '@sentry/react';
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { appEnv } from './config/env';
import { scrubText, withoutQuery } from './utils/privateText';

/**
 * Error reports keep the service running, so they do not wait for consent. That is only fair while they
 * say what broke and not who it was: no user, no visits, no clicks, no page contents.
 */

const MAX_DEPTH = 10;
const REMOVED_INTEGRATIONS = [
  'BrowserSession', // Reports every visit, also when nothing broke.
  'CultureContext', // Language and time zone.
  'Breadcrumbs', // Replaced below: without clicks and console output.
];

let sentryInitialized = false;

function scrub(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') {
    return scrubText(value);
  }
  if (typeof value !== 'object' || value === null || depth >= MAX_DEPTH) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => scrub(entry, depth + 1));
  }
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, scrub(entry, depth + 1)]));
}

function scrubEvent({ user: _user, request, ...event }: Sentry.ErrorEvent): Sentry.ErrorEvent {
  return {
    ...(scrub(event) as Sentry.ErrorEvent),
    // The browser's name and version, but not the page before this one.
    ...(request
      ? { request: { url: withoutQuery(request.url ?? ''), headers: { 'User-Agent': request.headers?.['User-Agent'] ?? '' } } }
      : {}),
  };
}

function isSentryEnabled(): boolean {
  return Boolean(appEnv.sentryDsn);
}

export function initializeSentry() {
  if (sentryInitialized || !isSentryEnabled() || typeof window === 'undefined') {
    return;
  }

  Sentry.init({
    dsn: appEnv.sentryDsn,
    environment: import.meta.env.MODE,
    sendDefaultPii: false,
    integrations: (defaults) => [
      ...defaults.filter(({ name }) => !REMOVED_INTEGRATIONS.includes(name)),
      Sentry.breadcrumbsIntegration({ console: false, dom: false }),
    ],
    beforeSend: scrubEvent,
    beforeBreadcrumb: (breadcrumb) => scrub(breadcrumb) as Sentry.Breadcrumb,
  });

  sentryInitialized = true;
}

/** The pages and requests of one user must not show up in an error of the next. */
export function clearSentryTrail() {
  if (sentryInitialized) {
    Sentry.getIsolationScope().clearBreadcrumbs();
    Sentry.getCurrentScope().clearBreadcrumbs();
  }
}

export function captureAppError(
  error: unknown,
  context: string,
  extras: Record<string, string | number> = {},
) {
  if (!isSentryEnabled()) {
    return;
  }

  initializeSentry();
  Sentry.withScope((scope) => {
    scope.setTag('app.context', context);

    if (Object.keys(extras).length > 0) {
      scope.setContext('details', extras);
    }

    if (error instanceof Error) {
      Sentry.captureException(error);
      return;
    }

    Sentry.captureMessage(`Non-error captured in ${context}: ${String(error)}`);
  });
}

export function SentryRouteTracker() {
  const { pathname } = useLocation();

  useEffect(() => {
    if (!isSentryEnabled()) {
      return;
    }

    initializeSentry();
    Sentry.setTag('route', withoutQuery(pathname));
  }, [pathname]);

  return null;
}
