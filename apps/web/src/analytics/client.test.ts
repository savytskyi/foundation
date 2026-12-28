import { beforeEach, describe, expect, test, vi } from 'vitest';

const posthog = vi.hoisted(() => ({
  init: vi.fn(), identify: vi.fn(), capture: vi.fn(), reset: vi.fn(), opt_out_capturing: vi.fn(),
}));
const firebase = vi.hoisted(() => ({
  isSupported: vi.fn(), setConsent: vi.fn(), initializeAnalytics: vi.fn(), logEvent: vi.fn(), setUserId: vi.fn(),
  setUserProperties: vi.fn(), setAnalyticsCollectionEnabled: vi.fn(),
}));
vi.mock('posthog-js', () => ({ default: posthog }));
vi.mock('firebase/analytics', () => firebase);
vi.mock('firebase/app', () => ({ initializeApp: () => 'app' }));

const clearSentryTrail = vi.hoisted(() => vi.fn());
vi.mock('../sentry', () => ({ clearSentryTrail }));

const deleteDatabase = vi.fn();
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** A new page: modules start empty, storage stays. */
async function openPage({ url = '/', posthogKey = 'phc_test', withFirebase = true } = {}) {
  vi.resetModules();
  window.history.replaceState(null, '', url);
  vi.stubEnv('VITE_POSTHOG_API_KEY', posthogKey);
  for (const name of ['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'APP_ID', 'MEASUREMENT_ID']) {
    vi.stubEnv(`VITE_FIREBASE_${name}`, withFirebase ? 'value' : '');
  }
  const consent = await import('./consent');
  const client = await import('./client');
  client.initializeAnalytics();
  const choose = (analytics: boolean, marketing = false) => consent.chooseConsent({ analytics, marketing }, null);
  return { ...client, choose };
}
type BeforeSend = (event: Record<string, unknown> | null) => Record<string, unknown> | null;
const beforeSend = () => (posthog.init.mock.calls[0][1] as { before_send: BeforeSend }).before_send;

const purchase = {
  purchaseKind: 'subscription', provider: 'stripe', productId: 'pro', productName: 'Pro', priceCents: 999, currency: 'USD',
} as const;

beforeEach(() => {
  vi.clearAllMocks();
  deleteDatabase.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  document.cookie.split('; ').forEach((cookie) => { document.cookie = `${cookie.split('=')[0]}=; Max-Age=0; path=/`; });
  vi.stubGlobal('indexedDB', { deleteDatabase });
  firebase.isSupported.mockResolvedValue(true);
  firebase.initializeAnalytics.mockReturnValue('analytics');
});

function expectSilence() {
  expect(posthog.init).not.toHaveBeenCalled();
  expect(firebase.isSupported).not.toHaveBeenCalled();
  expect(firebase.initializeAnalytics).not.toHaveBeenCalled();
}

describe('before consent', () => {
  test('nothing starts, whatever happens in the app', async () => {
    const page = await openPage({ url: '/login?utm_source=x&gclid=y' });
    page.startAnalytics();
    page.identifyUser('user-1');
    page.trackEvent('opened');
    page.trackLoginSuccess('email');
    page.trackPurchaseCompleted(purchase);
    page.resetAnalytics();
    await settle();

    expectSilence();
    expect(localStorage).toHaveLength(0);
    expect(document.cookie).toBe('');
    expect(clearSentryTrail).toHaveBeenCalled();
  });

  test('deletes what earlier versions left', async () => {
    document.cookie = '_ga=1; path=/';
    document.cookie = 'ph_test_posthog=1; path=/';
    document.cookie = 'other=1; path=/';
    localStorage.setItem('ph_test_posthog', '1');
    sessionStorage.setItem('__ph_x', '1');
    localStorage.setItem('mine', '1');
    await openPage();

    expect(document.cookie).toBe('other=1');
    expect(Object.keys(localStorage)).toEqual(['mine']);
    expect(sessionStorage).toHaveLength(0);
    expect(deleteDatabase.mock.calls).toEqual([['firebase-installations-database'], ['firebase-heartbeat-database']]);
  });

  test('clears accessible storage even when the other store is blocked', async () => {
    localStorage.setItem('ph_test_posthog', '1');
    localStorage.setItem('mine', '1');
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => { throw new Error('blocked'); });
    await openPage();
    expect(Object.keys(localStorage)).toEqual(['mine']);
    expectSilence();
  });

  test('continues cleanup when cookies and one database are blocked', async () => {
    vi.spyOn(document, 'cookie', 'get').mockImplementation(() => { throw new Error('blocked'); });
    deleteDatabase.mockImplementationOnce(() => { throw new Error('blocked'); });
    sessionStorage.setItem('__ph_x', '1');
    await openPage();
    expect(sessionStorage).toHaveLength(0);
    expect(deleteDatabase).toHaveBeenCalledWith('firebase-heartbeat-database');
    expectSilence();
  });

  test('works where storage and databases are blocked', async () => {
    vi.stubGlobal('indexedDB', undefined);
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => { throw new Error('blocked'); });
    await expect(openPage()).resolves.toBeDefined();
  });

  test('waits with an earlier yes until it is known who is signed in', async () => {
    (await openPage()).choose(true);
    const page = await openPage();
    await settle();
    expectSilence();
    page.startAnalytics();
    await vi.waitFor(() => expect(posthog.init).toHaveBeenCalledTimes(1));
  });
});

describe('after consent', () => {
  test('starts both SDKs once, limited to this app’s own events', async () => {
    const page = await openPage({ url: '/signup?utm_source=google&secret=1' });
    page.startAnalytics();
    page.choose(true);
    page.trackEvent('opened', { big: true, empty: ' ', none: null, bad: NaN, count: 2 });
    await vi.waitFor(() => expect(firebase.logEvent).toHaveBeenCalled());

    const { anonymousId } = JSON.parse(localStorage.getItem('template-react-app.attribution')!) as { anonymousId: string };
    expect(posthog.init).toHaveBeenCalledTimes(1);
    expect(posthog.init).toHaveBeenCalledWith('phc_test', expect.objectContaining({
      autocapture: false, disable_session_recording: true, advanced_disable_flags: true,
      bootstrap: { distinctID: anonymousId, isIdentifiedID: false },
    }));
    expect(posthog.capture).toHaveBeenCalledWith('opened', {
      platform: 'web', anonymous_id: anonymousId, session_id: expect.any(String), utm_source: 'google', latest_utm_source: 'google',
      initial_utm_source: 'google', landing_path: '/signup', latest_landing_path: '/signup', initial_landing_path: '/signup',
      big: true, count: 2,
    });
    expect(firebase.setConsent).toHaveBeenCalledWith(expect.objectContaining({ ad_storage: 'denied', ad_user_data: 'denied' }));
    expect(firebase.initializeAnalytics).toHaveBeenCalledWith('app', {
      config: expect.objectContaining({ send_page_view: false, allow_google_signals: false, page_location: 'http://localhost:3000/signup' }),
    });
    expect(firebase.logEvent).toHaveBeenCalledWith('analytics', 'opened', expect.objectContaining({ big: 'true', page_location: 'http://localhost:3000/signup' }));
  });

  test('knows the user only by ID', async () => {
    const page = await openPage({ url: '/?utm_source=google&gclid=click' });
    page.startAnalytics();
    page.choose(true, true);
    page.identifyUser('user-1');
    await vi.waitFor(() => expect(firebase.setUserId).toHaveBeenCalledWith('analytics', 'user-1'));

    expect(posthog.identify).toHaveBeenCalledWith(
      'user-1',
      { landing_path: '/', latest_landing_path: '/', utm_source: 'google', latest_utm_source: 'google', gclid: 'click', latest_gclid: 'click' },
      { $initial_landing_path: '/', $initial_gclid: 'click', initial_utm_source: 'google' },
    );
    expect(firebase.setUserProperties).toHaveBeenCalledWith('analytics', {
      gclid: 'click', latest_gclid: 'click', initial_gclid: 'click', utm_source: 'google',
    });
  });

  test('removes addresses and click IDs that PostHog adds by itself', async () => {
    const page = await openPage();
    page.startAnalytics();
    page.choose(true);
    await vi.waitFor(() => expect(posthog.init).toHaveBeenCalled());
    const properties = {
      $current_url: 'https://app.example.com/auth/reset-password/uid/token?email=a@b.co', $pathname: '/auth/reset-password/uid/token',
      $session_entry_gclid: 'click', gclid: 'click', count: 1, plan: 'pro',
    };
    const clean = {
      $current_url: 'https://app.example.com/auth/reset-password/:uid/:token', $pathname: '/auth/reset-password/:uid/:token', count: 1, plan: 'pro',
    };

    expect(beforeSend()({ event: 'x', properties, $set: properties, $set_once: properties }))
      .toEqual({ event: 'x', properties: clean, $set: clean, $set_once: clean });
    expect(beforeSend()({ event: 'x', properties: {} })).toEqual({ event: 'x', properties: {} });
    expect(beforeSend()(null)).toBeNull();

    localStorage.clear(); // Withdrawn in another tab, which this one has not noticed yet.
    expect(beforeSend()({ event: 'x', properties })).toBeNull();
  });

  test('reports logins and purchases to Firebase', async () => {
    const page = await openPage({ posthogKey: '' });
    page.startAnalytics();
    page.choose(true);
    page.trackLoginSuccess('google');
    page.trackPurchaseCompleted(purchase);
    page.trackPurchaseCompleted({ ...purchase, providerProductId: 'price_1', duration: 'month', planId: 'pro', subscriptionId: 's', isConsumable: false, value: 1 });
    await vi.waitFor(() => expect(firebase.logEvent).toHaveBeenCalledTimes(4));

    expect(posthog.init).not.toHaveBeenCalled();
    expect(firebase.logEvent.mock.calls.map(([, name]) => name as string)).toEqual(['login_success', 'login', 'purchase_completed', 'purchase_completed']);
    expect(firebase.logEvent).toHaveBeenCalledWith('analytics', 'login', expect.objectContaining({ method: 'google' }));
    expect(firebase.logEvent).toHaveBeenLastCalledWith('analytics', 'purchase_completed', expect.objectContaining({ price: 9.99, is_consumable: 'false', value: 1 }));
  });

  test('stays quiet when an SDK is blocked or not supported', async () => {
    posthog.init.mockImplementationOnce(() => { throw new Error('blocked'); });
    firebase.isSupported.mockResolvedValue(false);
    const page = await openPage();
    page.startAnalytics();
    page.choose(true);
    page.trackEvent('opened');
    await settle();
    page.resetAnalytics();
    page.choose(false);
    await settle();

    expect(posthog.capture).not.toHaveBeenCalled();
    expect(firebase.initializeAnalytics).not.toHaveBeenCalled();
  });
});

describe('withdrawal', () => {
  test('stops both SDKs for the rest of the page and deletes their data', async () => {
    const page = await openPage();
    page.startAnalytics();
    page.choose(true);
    await vi.waitFor(() => expect(firebase.initializeAnalytics).toHaveBeenCalled());
    await settle();
    document.cookie = '_ga=1; path=/';
    localStorage.setItem('ph_test_posthog', '1');
    expect(page.mustReload()).toBe(false);

    page.choose(false);
    page.trackEvent('late');
    await vi.waitFor(() => expect(firebase.setAnalyticsCollectionEnabled).toHaveBeenCalledWith('analytics', false));
    expect(posthog.opt_out_capturing).toHaveBeenCalledTimes(1);
    expect(page.mustReload()).toBe(true);
    expect(document.cookie).toBe('');
    expect(Object.keys(localStorage)).toEqual(['template-react-app.consent']);

    page.choose(true);
    page.trackEvent('again');
    await settle();
    expect(posthog.capture).not.toHaveBeenCalled();
    expect(firebase.logEvent).not.toHaveBeenCalled();
    expect(posthog.opt_out_capturing).toHaveBeenCalledTimes(1);
  });

  test('of marketing alone also starts over, because the SDKs already know the click IDs', async () => {
    const page = await openPage({ url: '/?gclid=click', withFirebase: false });
    page.startAnalytics();
    page.choose(true, true);
    await vi.waitFor(() => expect(posthog.init).toHaveBeenCalled());
    page.choose(true, false);
    await vi.waitFor(() => expect(posthog.opt_out_capturing).toHaveBeenCalled());
    expect(page.mustReload()).toBe(true);
  });

  test('while an SDK is still loading keeps it from starting', async () => {
    const page = await openPage();
    page.startAnalytics();
    page.choose(true);
    page.identifyUser('user-1');
    page.choose(false);
    await settle();

    expect(posthog.init).not.toHaveBeenCalled();
    expect(firebase.initializeAnalytics).not.toHaveBeenCalled();
  });
});

describe('logout', () => {
  test('gives the next user new IDs in PostHog and ends Firebase, which cannot do that', async () => {
    const page = await openPage();
    page.startAnalytics();
    page.choose(true);
    page.identifyUser('ada');
    await vi.waitFor(() => expect(firebase.setUserId).toHaveBeenCalled());
    page.resetAnalytics();
    page.resetAnalytics();
    page.identifyUser('ben');
    page.trackEvent('opened');
    await vi.waitFor(() => expect(posthog.capture).toHaveBeenCalled());

    expect(posthog.reset).toHaveBeenCalledWith(true);
    expect(posthog.reset.mock.invocationCallOrder[0]).toBeLessThan(posthog.identify.mock.invocationCallOrder[1]);
    expect(firebase.setAnalyticsCollectionEnabled).toHaveBeenCalledTimes(1);
    expect(firebase.setUserId).toHaveBeenCalledTimes(1);
    expect(firebase.logEvent).not.toHaveBeenCalled();
  });
});
