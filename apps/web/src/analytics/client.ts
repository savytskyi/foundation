import type { Analytics } from 'firebase/analytics';
import type { CaptureResult, PostHog } from 'posthog-js';
import { appEnv, hasFirebaseAnalyticsConfig } from '../config/env';
import { clearSentryTrail } from '../sentry';
import { toMajorUnits } from '../utils/format';
import { withoutQuery } from '../utils/privateText';
import { applyAttribution, captureLanding, forgetLanding, getAttributionProperties } from './attribution';
import { allows, onConsentChange } from './consent';

type EventProperties = Record<string, string | number | boolean>;

type FirebaseClient = typeof import('firebase/analytics') & { analytics: Analytics };

const POSTHOG_KEYS = /^(__)?ph_/;
const FIREBASE_DATABASES = ['firebase-installations-database', 'firebase-heartbeat-database'];
const CLICK_ID_PROPERTY = /(clid|clkid|gad_source|gbraid|wbraid|li_fat_id|igshid|ttclid|rdt_cid|epik|sccid|irclid|_kx|mc_cid)$/;

// Each SDK is downloaded only when it is configured and somebody agreed. Calls wait for it in the order they
// were made. Analytics is optional, so a blocked or failed download just leaves it off.
let posthogPromise: Promise<PostHog | null> | null = null;
let firebasePromise: Promise<FirebaseClient | null> | null = null;
/** False until it is known who is signed in: the account may have withdrawn on another device. */
let isReady = false;
let usedMarketing = false;
let isStopped = false;
let isFirebaseStopped = false;

function toEventScalar(value: unknown): string | number | boolean | undefined {
  if (typeof value === 'string') {
    return value.trim() || undefined;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }

  if (typeof value === 'boolean') {
    return value;
  }

  return undefined;
}

function sanitizeEventProperties(properties: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(properties)
      .map(([key, value]) => {
        const nextValue = toEventScalar(value);
        return nextValue === undefined ? null : [key, nextValue];
      })
      .filter((entry): entry is [string, string | number | boolean] => entry !== null),
  ) as EventProperties;
}

function toFirebaseProperties(properties: EventProperties) {
  return Object.fromEntries(
    Object.entries(properties).map(([key, value]) => [
      key,
      typeof value === 'boolean' ? (value ? 'true' : 'false') : value,
    ]),
  ) as Record<string, string | number>;
}

function buildEventProperties(properties: Record<string, unknown> = {}) {
  const attribution = getAttributionProperties();

  return sanitizeEventProperties({
    platform: 'web',
    ...attribution.ids,
    ...attribution.current,
    ...attribution.initial,
    ...properties,
  });
}

/** The SDKs add the full address of the page and of the previous one by themselves. */
function sanitizeSdkProperties(properties: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(properties)
      .filter(([name]) => allows('marketing') || !CLICK_ID_PROPERTY.test(name))
      .map(([name, value]) => [name, typeof value === 'string' && /^(https?:\/)?\//.test(value) ? withoutQuery(value) : value]),
  );
}

function sanitizePostHogEvent(event: CaptureResult | null): CaptureResult | null {
  return event && allows('analytics')
    ? {
        ...event,
        properties: sanitizeSdkProperties(event.properties),
        $set: event.$set && sanitizeSdkProperties(event.$set),
        $set_once: event.$set_once && sanitizeSdkProperties(event.$set_once),
      }
    : null;
}

async function loadPostHog(): Promise<PostHog> {
  const { default: posthog } = await import('posthog-js');
  assertAllowed();
  const { anonymous_id: visitorId } = getAttributionProperties().ids;

  posthog.init(appEnv.posthogApiKey, {
    api_host: appEnv.posthogHost,
    // Only the events of this app. Nothing else is recorded or downloaded.
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    capture_performance: false,
    disable_session_recording: true,
    disable_surveys: true,
    advanced_disable_flags: true,
    disable_external_dependency_loading: true,
    save_referrer: false,
    save_campaign_params: false,
    mask_personal_data_properties: true,
    // Readable by this host only, so that a withdrawal can delete it.
    cross_subdomain_cookie: false,
    person_profiles: 'identified_only',
    before_send: sanitizePostHogEvent,
    bootstrap: { distinctID: visitorId, isIdentifiedID: false },
  });

  return posthog;
}

async function loadFirebase(): Promise<FirebaseClient | null> {
  const [{ initializeApp }, firebase] = await Promise.all([import('firebase/app'), import('firebase/analytics')]);

  if (!(await firebase.isSupported())) {
    return null;
  }

  assertAllowed();
  firebase.setConsent({
    analytics_storage: 'granted',
    functionality_storage: 'denied',
    personalization_storage: 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  });
  const analytics = firebase.initializeAnalytics(initializeApp(appEnv.firebase), {
    config: {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      ...getPageParameters(),
    },
  });
  return { ...firebase, analytics };
}

/** Google's script would otherwise send the full address, with one-time links and click IDs. */
const getPageParameters = () => ({
  page_location: withoutQuery(window.location.href),
  page_referrer: withoutQuery(document.referrer),
});

/** An SDK that was told to stop is not started again before the next page load. */
const mayRun = () => isReady && !isStopped && allows('analytics');

function assertAllowed() {
  if (!mayRun()) {
    throw new Error('Analytics consent was withdrawn while the SDK was loading.');
  }
}

// Consent is checked when an event happens and again when the SDK is ready to take it.
function withPostHog(use: (posthog: PostHog) => void) {
  if (appEnv.posthogApiKey && mayRun()) {
    posthogPromise ??= loadPostHog().catch(() => null);
    void posthogPromise.then((posthog) => posthog && mayRun() && use(posthog));
  }
}

function withFirebase(use: (firebase: FirebaseClient) => void) {
  if (hasFirebaseAnalyticsConfig() && !isFirebaseStopped && mayRun()) {
    firebasePromise ??= loadFirebase().catch(() => null);
    void firebasePromise.then((firebase) => firebase && !isFirebaseStopped && mayRun() && use(firebase));
  }
}

function deleteCookies(pattern: RegExp) {
  const labels = window.location.hostname.split('.');
  const domains = ['', ...labels.map((_label, index) => `; domain=${labels.slice(index).join('.')}`)];

  for (const cookie of document.cookie.split('; ')) {
    const name = cookie.replace(/=.*/, '');
    if (pattern.test(name)) {
      domains.forEach((domain) => {
        document.cookie = `${name}=; Max-Age=0; path=/${domain}`;
      });
    }
  }
}

// Browsers can deny each storage API independently. Keep cleaning the accessible ones.
function tryCleanup(remove: () => void) {
  try {
    remove();
  } catch {
    // A blocked store must not interrupt startup or consent withdrawal.
  }
}

function deletePostHogData() {
  tryCleanup(() => deleteCookies(POSTHOG_KEYS));
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    tryCleanup(() => {
      const storage = window[name];
      Object.keys(storage).filter((key) => POSTHOG_KEYS.test(key)).forEach((key) => storage.removeItem(key));
    });
  }
}

function deleteFirebaseData() {
  tryCleanup(() => deleteCookies(/^_ga/));
  FIREBASE_DATABASES.forEach((name) => tryCleanup(() => window.indexedDB?.deleteDatabase(name)));
}

/** Google's script keeps its visitor ID until the page is left, so it cannot start over for somebody else. */
function stopFirebase() {
  if (firebasePromise && !isFirebaseStopped) {
    isFirebaseStopped = true;
    void firebasePromise.then((firebase) => {
      firebase?.setAnalyticsCollectionEnabled(firebase.analytics, false);
      deleteFirebaseData();
    });
  }
}

function applyConsent() {
  applyAttribution();

  const isWithdrawn = !allows('analytics') || (usedMarketing && !allows('marketing'));
  usedMarketing = allows('marketing');

  if (isWithdrawn && (posthogPromise || firebasePromise) && !isStopped) {
    stopFirebase();
    isStopped = true;
    void posthogPromise?.then((posthog) => {
      posthog?.opt_out_capturing();
      deletePostHogData();
    });
  }

  withPostHog(() => undefined);
  withFirebase(() => undefined);
}

/** Notes how the page was reached and deletes what earlier visits left behind without consent. Sends nothing. */
export function initializeAnalytics() {
  captureLanding();

  if (!allows('analytics')) {
    // PostHog also writes once more while a page closes after a withdrawal.
    deletePostHogData();
    deleteFirebaseData();
  }

  applyConsent();
  onConsentChange(applyConsent);
}

/** Starts what the current choice allows. */
export function startAnalytics() {
  isReady = true;
  applyConsent();
}

/** After a withdrawal the SDKs are quiet but still in memory. Loading the page again removes them. */
export const mustReload = () => isStopped;

/** Links the visitor to the account. Only the ID: name, address and phone number stay out. */
export function identifyUser(userId: string) {
  const { current, initial } = getAttributionProperties();
  const { initial_landing_path, initial_gclid, ...otherInitial } = initial;
  const setOnce = sanitizeEventProperties({
    $initial_landing_path: initial_landing_path,
    $initial_gclid: initial_gclid,
    ...otherInitial,
  });

  withPostHog((posthog) => posthog.identify(userId, current, setOnce));

  withFirebase(({ analytics, setUserId, setUserProperties }) => {
    setUserId(analytics, userId);
    setUserProperties(
      analytics,
      sanitizeEventProperties({
        gclid: current.gclid,
        initial_gclid,
        latest_gclid: current.latest_gclid,
        utm_source: current.utm_source,
        utm_medium: current.utm_medium,
        utm_campaign: current.utm_campaign,
      }),
    );
  });
}

/** On logout and before another account takes over. Whoever comes next must not be linked to this user. */
export function resetAnalytics() {
  clearSentryTrail();
  forgetLanding();
  void posthogPromise?.then((posthog) => posthog?.reset(true));
  stopFirebase();
}

function logFirebaseEvent(eventName: string, properties: EventProperties) {
  withFirebase(({ analytics, logEvent }) =>
    logEvent(analytics, eventName, { ...toFirebaseProperties(properties), ...getPageParameters() }),
  );
}

export function trackEvent(
  eventName: string,
  properties: Record<string, unknown> = {},
) {
  const eventProperties = buildEventProperties(properties);

  withPostHog((posthog) => posthog.capture(eventName, eventProperties));
  logFirebaseEvent(eventName, eventProperties);
}

export function trackLoginSuccess(authMethod: string) {
  logFirebaseEvent('login_success', sanitizeEventProperties({ platform: 'web', auth_method: authMethod }));
  logFirebaseEvent('login', { method: authMethod });
}

type PurchaseCompletedInput = {
  purchaseKind: 'one_time' | 'subscription';
  provider: 'stripe' | 'apple_iap' | 'google_iap';
  productId: string;
  providerProductId?: string | null;
  productName: string;
  priceCents: number;
  currency: string;
  duration?: string | null;
  planId?: string | null;
  subscriptionId?: string | null;
  isConsumable?: boolean;
  value?: number;
};

export function trackPurchaseCompleted(input: PurchaseCompletedInput) {
  const properties = buildEventProperties({
    purchase_kind: input.purchaseKind,
    provider: input.provider,
    product_id: input.productId,
    provider_product_id: input.providerProductId ?? undefined,
    product_name: input.productName,
    price: toMajorUnits(input.priceCents, input.currency),
    price_cents: input.priceCents,
    currency: input.currency,
    duration: input.duration ?? undefined,
    plan_id: input.planId ?? undefined,
    subscription_id: input.subscriptionId ?? undefined,
    is_consumable: input.isConsumable ?? undefined,
    value: input.value ?? undefined,
  });

  logFirebaseEvent('purchase_completed', properties);
}
