import { beforeEach, describe, expect, test, vi } from 'vitest';
import { applyAttribution, captureLanding, forgetAttribution, getAttribution, getAttributionProperties } from './attribution';

const consent = vi.hoisted(() => ({ analytics: false, marketing: false }));
vi.mock('./consent', () => ({ allows: (purpose: 'analytics' | 'marketing') => consent[purpose] }));

const KEY = 'template-react-app.attribution';
const LINK = '/signup?utm_source=google&utm_medium=cpc&utm_campaign=spring&gclid=click-1&fbclid=fb-1&email=ada@example.com';

function visit(url: string, referrer = '') {
  window.history.replaceState(null, '', url);
  vi.spyOn(document, 'referrer', 'get').mockReturnValue(referrer);
  captureLanding();
  applyAttribution();
}
const allow = (analytics: boolean, marketing: boolean) => Object.assign(consent, { analytics, marketing });

beforeEach(() => {
  allow(false, false);
  forgetAttribution();
});

describe('attribution', () => {
  test('stores and tells nothing before consent, and deletes what earlier versions stored without asking', () => {
    localStorage.setItem(KEY, JSON.stringify({ anonymousId: 'old', gclid: 'old' }));
    localStorage.setItem('template-react-app.analytics-session', 'old');
    visit(LINK);

    expect(localStorage).toHaveLength(0);
    expect(getAttribution()).toBeUndefined();
    expect(getAttributionProperties()).toEqual({ ids: {}, current: {}, initial: {} });
  });

  test('uses the address of the visit once somebody agrees, without its query', () => {
    visit(LINK, 'https://news.example/post?reader=ada@example.com');
    allow(true, false);
    applyAttribution();

    expect(getAttribution()).toEqual({
      anonymousId: expect.stringMatching(/^[\w-]{36}$/), sessionId: expect.stringMatching(/^[\w-]{36}$/),
      platform: 'web', capturedAt: expect.any(String), updatedAt: expect.any(String),
      landingPath: '/signup', latestLandingPath: '/signup', landingReferrer: 'https://news.example/post',
      utmSource: 'google', utmMedium: 'cpc', utmCampaign: 'spring',
      latestUtmSource: 'google', latestUtmMedium: 'cpc', latestUtmCampaign: 'spring',
    });
    expect(localStorage.getItem(KEY)).not.toMatch(/click-1|fb-1|ada@/);
  });

  test('keeps only click IDs, and no visitor ID, with marketing alone', () => {
    allow(false, true);
    visit(LINK);
    expect(getAttribution()).toEqual({ gclid: 'click-1', latestGclid: 'click-1', fbclid: 'fb-1', latestFbclid: 'fb-1' });
  });

  test('remembers the first visit and the latest campaign', () => {
    allow(true, true);
    visit(LINK);
    const { anonymousId } = getAttribution()!;
    visit('/pricing?utm_source=newsletter&msclkid=ms-1');
    visit('/login');

    expect(getAttribution()).toMatchObject({
      anonymousId, landingPath: '/signup', latestLandingPath: '/pricing', utmSource: 'google', latestUtmSource: 'newsletter',
      gclid: 'click-1', msclkid: 'ms-1', latestMsclkid: 'ms-1',
    });
    expect(getAttributionProperties()).toMatchObject({
      ids: { anonymous_id: anonymousId },
      current: { landing_path: '/pricing', utm_source: 'newsletter', latest_utm_source: 'newsletter', gclid: 'click-1' },
      initial: { initial_landing_path: '/signup', initial_utm_source: 'google', initial_gclid: 'click-1' },
    });
  });

  test('deletes the withdrawn part and keeps the rest', () => {
    allow(true, true);
    visit(LINK);
    allow(true, false);
    applyAttribution();
    expect(localStorage.getItem(KEY)).not.toMatch(/click-1|fb-1/);
    expect(getAttribution()).toMatchObject({ utmSource: 'google' });
    allow(false, false);
    applyAttribution();
    expect(localStorage).toHaveLength(0);
  });

  test('does not hold a one-time link', () => {
    allow(true, true);
    visit('/auth/reset-password/uid-1/token-1');
    expect(getAttribution()).toMatchObject({ landingPath: '/auth/reset-password/:uid/:token' });
  });

  test('does not take visitor IDs from a link, which could be somebody else’s', () => {
    allow(true, true);
    visit('/login?anonymous_id=victim&session_id=victim&landing_path=/victim');
    expect(JSON.stringify(getAttribution())).not.toContain('victim');
  });

  test('starts over with new IDs after logout', () => {
    allow(true, true);
    visit(LINK);
    const { anonymousId, sessionId } = getAttribution()!;
    forgetAttribution();
    expect(getAttribution()).toBeUndefined();
    applyAttribution();
    expect(getAttribution()).toMatchObject({ platform: 'web' });
    expect(getAttribution()).not.toHaveProperty('utmSource');
    expect([anonymousId, sessionId]).not.toContain(getAttribution()!.anonymousId);
    expect(getAttribution()!.sessionId).not.toBe(sessionId);
  });

  test('works without storage, and ignores a damaged value', () => {
    allow(true, true);
    localStorage.setItem(KEY, '{');
    expect(getAttribution()).toBeUndefined();

    const blocked = () => { throw new Error('blocked'); };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);
    visit(LINK);
    expect(getAttribution()).toMatchObject({ utmSource: 'google' });
  });

  test('ignores fields that are not text', () => {
    allow(true, true);
    localStorage.setItem(KEY, JSON.stringify({ utmSource: 5, utmMedium: '' }));
    expect(getAttribution()).toBeUndefined();
  });
});
