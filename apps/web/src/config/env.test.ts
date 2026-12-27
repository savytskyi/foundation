import { describe, expect, test, vi } from 'vitest';

describe('env helpers', () => {
  test('uses defaults when env values are absent', async () => {
    vi.stubEnv('VITE_APP_NAME', '');
    vi.stubEnv('VITE_API_BASE_URL', '');
    vi.stubEnv('VITE_FEATURE_STORE', '');
    vi.stubEnv('VITE_FEATURE_SUBSCRIPTIONS', '');
    vi.stubEnv('VITE_FEATURE_ATTRIBUTION', '');
    vi.stubEnv('VITE_SENTRY_DSN', '');
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    vi.stubEnv('VITE_APPLE_SERVICE_ID', '');
    vi.stubEnv('VITE_APPLE_REDIRECT_URI', '');
    vi.stubEnv('VITE_STRIPE_PUBLISHABLE_KEY', '');
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '');
    vi.stubEnv('VITE_POSTHOG_API_KEY', '');
    vi.stubEnv('VITE_POSTHOG_HOST', '');
    vi.stubEnv('VITE_FIREBASE_API_KEY', '');
    vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', '');
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', '');
    vi.stubEnv('VITE_FIREBASE_STORAGE_BUCKET', '');
    vi.stubEnv('VITE_FIREBASE_MESSAGING_SENDER_ID', '');
    vi.stubEnv('VITE_FIREBASE_APP_ID', '');
    vi.stubEnv('VITE_FIREBASE_MEASUREMENT_ID', '');
    vi.resetModules();
    const { appEnv, hasFirebaseAnalyticsConfig, resolveApiUrl } = await import('./env');

    expect(appEnv).toEqual({
      appName: 'React Template App',
      apiBaseUrl: '',
      features: { store: true, subscriptions: true, billing: true, attribution: false },
      sentryDsn: '',
      googleClientId: '',
      appleServiceId: '',
      appleRedirectUri: '',
      stripePublishableKey: '',
      turnstileSiteKey: '',
      posthogApiKey: '',
      posthogHost: 'https://us.i.posthog.com',
      firebase: {
        apiKey: '',
        authDomain: '',
        projectId: '',
        storageBucket: '',
        messagingSenderId: '',
        appId: '',
        measurementId: '',
      },
    });
    expect(hasFirebaseAnalyticsConfig()).toBe(false);
    expect(resolveApiUrl('/api/settings/privacy-policy')).toBe('/api/settings/privacy-policy');
    expect(resolveApiUrl('api/settings/privacy-policy')).toBe('/api/settings/privacy-policy');
  });

  test('normalizes configured env values and enables firebase analytics when complete', async () => {
    vi.stubEnv('VITE_APP_NAME', '  Custom App  ');
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com/');
    vi.stubEnv('VITE_FEATURE_STORE', ' False ');
    vi.stubEnv('VITE_SENTRY_DSN', '  https://sentry.example.com/123  ');
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'google-id');
    vi.stubEnv('VITE_APPLE_SERVICE_ID', 'apple-id');
    vi.stubEnv('VITE_APPLE_REDIRECT_URI', 'https://example.com/callback');
    vi.stubEnv('VITE_STRIPE_PUBLISHABLE_KEY', 'pk_test');
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '  turnstile-key  ');
    vi.stubEnv('VITE_POSTHOG_API_KEY', '  phc_test  ');
    vi.stubEnv('VITE_POSTHOG_HOST', 'https://eu.i.posthog.com/');
    vi.stubEnv('VITE_FIREBASE_API_KEY', 'firebase-api-key');
    vi.stubEnv('VITE_FIREBASE_AUTH_DOMAIN', 'firebase.example.com');
    vi.stubEnv('VITE_FIREBASE_PROJECT_ID', 'firebase-project');
    vi.stubEnv('VITE_FIREBASE_STORAGE_BUCKET', 'firebase-bucket');
    vi.stubEnv('VITE_FIREBASE_MESSAGING_SENDER_ID', 'firebase-sender');
    vi.stubEnv('VITE_FIREBASE_APP_ID', 'firebase-app');
    vi.stubEnv('VITE_FIREBASE_MEASUREMENT_ID', 'G-TEST123');
    vi.resetModules();

    const { appEnv, hasFirebaseAnalyticsConfig, resolveApiUrl } = await import('./env');

    expect(appEnv).toEqual({
      appName: 'Custom App',
      apiBaseUrl: 'https://api.example.com',
      features: { store: false, subscriptions: true, billing: true, attribution: false },
      sentryDsn: 'https://sentry.example.com/123',
      googleClientId: 'google-id',
      appleServiceId: 'apple-id',
      appleRedirectUri: 'https://example.com/callback',
      stripePublishableKey: 'pk_test',
      turnstileSiteKey: 'turnstile-key',
      posthogApiKey: 'phc_test',
      posthogHost: 'https://eu.i.posthog.com',
      firebase: {
        apiKey: 'firebase-api-key',
        authDomain: 'firebase.example.com',
        projectId: 'firebase-project',
        storageBucket: 'firebase-bucket',
        messagingSenderId: 'firebase-sender',
        appId: 'firebase-app',
        measurementId: 'G-TEST123',
      },
    });
    expect(hasFirebaseAnalyticsConfig()).toBe(true);
    expect(resolveApiUrl('api/test')).toBe('https://api.example.com/api/test');
  });

  test.each([
    ['nothing', {}, false],
    ['PostHog', { VITE_POSTHOG_API_KEY: 'phc' }, true],
    ['the attribution feature', { VITE_FEATURE_ATTRIBUTION: ' True ' }, true],
    ['an unclear value', { VITE_FEATURE_ATTRIBUTION: 'yes' }, false],
    ['error reports alone', { VITE_SENTRY_DSN: 'https://key@example.com/1' }, false],
  ])('needs to ask for consent with %s: %o', async (_name, values, expected) => {
    Object.entries(values).forEach(([name, value]) => vi.stubEnv(name, value));
    vi.resetModules();
    const { hasOptionalAnalytics } = await import('./env');
    expect(hasOptionalAnalytics()).toBe(expected);
  });
});
