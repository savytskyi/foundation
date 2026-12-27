function trimEnv(value: string | undefined): string {
  return value?.trim() ?? '';
}

const DEFAULT_POSTHOG_HOST = 'https://us.i.posthog.com';

function normalizeBaseUrl(value: string): string {
  if (!value) {
    return '';
  }

  return value.endsWith('/') ? value.slice(0, -1) : value;
}

function isEnabled(value: string | undefined): boolean {
  return trimEnv(value).toLowerCase() !== 'false';
}

const billingEnabled = isEnabled(import.meta.env.VITE_FEATURE_BILLING);
const hasStore = billingEnabled && isEnabled(import.meta.env.VITE_FEATURE_STORE);
const hasSubscriptions = billingEnabled && isEnabled(import.meta.env.VITE_FEATURE_SUBSCRIPTIONS);

export const appEnv = {
  appName: trimEnv(import.meta.env.VITE_APP_NAME) || 'React Template App',
  apiBaseUrl: normalizeBaseUrl(trimEnv(import.meta.env.VITE_API_BASE_URL)),
  /** Optional parts of the product. Sign-in methods switch on when their key is set. */
  features: {
    store: hasStore,
    subscriptions: hasSubscriptions,
    /** Cards and invoices, needed by either of the above. */
    billing: hasStore || hasSubscriptions,
    /** Campaign and visitor IDs for the API, for example when only the API reports to PostHog. */
    attribution: trimEnv(import.meta.env.VITE_FEATURE_ATTRIBUTION).toLowerCase() === 'true',
  },
  sentryDsn: trimEnv(import.meta.env.VITE_SENTRY_DSN),
  googleClientId: trimEnv(import.meta.env.VITE_GOOGLE_CLIENT_ID),
  appleServiceId: trimEnv(import.meta.env.VITE_APPLE_SERVICE_ID),
  appleRedirectUri: trimEnv(import.meta.env.VITE_APPLE_REDIRECT_URI),
  stripePublishableKey: hasStore || hasSubscriptions ? trimEnv(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY) : '',
  turnstileSiteKey: trimEnv(import.meta.env.VITE_TURNSTILE_SITE_KEY),
  posthogApiKey: trimEnv(import.meta.env.VITE_POSTHOG_API_KEY),
  posthogHost: normalizeBaseUrl(trimEnv(import.meta.env.VITE_POSTHOG_HOST) || DEFAULT_POSTHOG_HOST),
  firebase: {
    apiKey: trimEnv(import.meta.env.VITE_FIREBASE_API_KEY),
    authDomain: trimEnv(import.meta.env.VITE_FIREBASE_AUTH_DOMAIN),
    projectId: trimEnv(import.meta.env.VITE_FIREBASE_PROJECT_ID),
    storageBucket: trimEnv(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET),
    messagingSenderId: trimEnv(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID),
    appId: trimEnv(import.meta.env.VITE_FIREBASE_APP_ID),
    measurementId: trimEnv(import.meta.env.VITE_FIREBASE_MEASUREMENT_ID),
  },
};

export function hasFirebaseAnalyticsConfig(): boolean {
  return Boolean(
    appEnv.firebase.apiKey &&
      appEnv.firebase.authDomain &&
      appEnv.firebase.projectId &&
      appEnv.firebase.appId &&
      appEnv.firebase.measurementId,
  );
}

/** Whether this installation uses anything that needs consent. If not, nobody is asked. */
export function hasOptionalAnalytics(): boolean {
  return Boolean(appEnv.posthogApiKey) || hasFirebaseAnalyticsConfig() || appEnv.features.attribution;
}

export function resolveApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${appEnv.apiBaseUrl}${normalizedPath}`;
}
