import {
  buildAttributionEventProperties,
  buildAttributionSetOnceProperties,
  copyAttributionPayload,
  getAttributionAnonymousId,
  mergeAttributionPayload,
  pickConsentedAttribution,
  sanitizeAttributionPayload,
} from '../../services/attributionService';

describe('attributionService', () => {
  describe('sanitizeAttributionPayload', () => {
    it('removes blank and invalid nested values while preserving real attribution data', () => {
      expect(
        sanitizeAttributionPayload({
          anonymousId: ' anon-123 ',
          utmSource: ' google ',
          latestUtmSource: '   ',
          retries: 2,
          subscribed: false,
          nullable: null,
          invalidNumber: Number.NaN,
          nested: {
            keep: ' value ',
            remove: ' ',
            nullish: null,
            invalid: Number.POSITIVE_INFINITY,
            list: [' first ', '', null, 7, { deep: ' ok ', empty: '' }, undefined],
          },
          emptyObject: { blank: ' ' },
          emptyArray: [' ', undefined],
        }),
      ).toEqual({
        anonymousId: 'anon-123',
        utmSource: 'google',
        retries: 2,
        subscribed: false,
        nullable: null,
        nested: {
          keep: 'value',
          nullish: null,
          list: ['first', null, 7, { deep: 'ok' }],
        },
      });
    });

    it('returns null for non-object roots, arrays, and objects that sanitize to empty', () => {
      expect(sanitizeAttributionPayload('google')).toBeNull();
      expect(sanitizeAttributionPayload(['google'])).toBeNull();
      expect(
        sanitizeAttributionPayload({
          blank: ' ',
          invalid: undefined,
          nested: { onlyBlank: '' },
        }),
      ).toBeNull();
    });
  });

  describe('mergeAttributionPayload', () => {
    it('merges sanitized payloads and lets new values override older values', () => {
      expect(
        mergeAttributionPayload(
          {
            utmSource: 'google',
            gclid: 'gclid-initial',
            nested: { firstTouch: 'landing-page' },
          },
          {
            latestUtmSource: 'newsletter',
            gclid: '  ',
            nested: { latestTouch: 'pricing-page' },
          },
        ),
      ).toEqual({
        utmSource: 'google',
        gclid: 'gclid-initial',
        latestUtmSource: 'newsletter',
        nested: { latestTouch: 'pricing-page' },
      });
    });

    it('falls back to whichever side produces a valid payload', () => {
      expect(mergeAttributionPayload(null, { utmCampaign: ' launch ' })).toEqual({
        utmCampaign: 'launch',
      });
      expect(mergeAttributionPayload({ utmCampaign: 'launch' }, 'invalid')).toEqual({
        utmCampaign: 'launch',
      });
      expect(mergeAttributionPayload('invalid', ['still-invalid'])).toBeNull();
    });
  });

  describe('copyAttributionPayload', () => {
    it('returns a sanitized copy and omits invalid payloads', () => {
      const source = {
        anonymousId: ' anon-1 ',
        nested: { campaign: ' spring ' },
      };

      const copied = copyAttributionPayload(source);

      expect(copied).toEqual({
        anonymousId: 'anon-1',
        nested: { campaign: 'spring' },
      });
      expect(copied).not.toBe(source);
      expect(copied?.nested).not.toBe(source.nested);
      expect(copyAttributionPayload('invalid')).toBeUndefined();
    });
  });

  describe('getAttributionAnonymousId', () => {
    it('returns only string anonymous IDs from sanitized payloads', () => {
      expect(getAttributionAnonymousId({ anonymousId: ' anon-42 ' })).toBe('anon-42');
      expect(getAttributionAnonymousId({ anonymousId: 42 })).toBeUndefined();
      expect(getAttributionAnonymousId('invalid')).toBeUndefined();
    });
  });

  describe('buildAttributionEventProperties', () => {
    it('builds event properties with latest-value fallbacks and omits empty fields', () => {
      expect(
        buildAttributionEventProperties({
          anonymousId: ' anon-1 ',
          sessionId: ' session-1 ',
          landingPath: ' /pricing ',
          latestLandingPath: ' ',
          utmSource: 'google',
          latestUtmSource: 'newsletter',
          utmMedium: 'cpc',
          latestUtmMedium: ' ',
          utmCampaign: 'launch',
          latestUtmCampaign: 'relaunch',
          utmContent: 'hero',
          latestUtmContent: 'variant-b',
          utmTerm: 'crm',
          latestUtmTerm: ' ',
          gclid: 'gclid-initial',
          latestGclid: 'gclid-latest',
          fbclid: 'fbclid-initial',
          msclkid: 'msclkid-initial',
          appsflyerId: 'af-id',
          appsflyerMediaSource: 'meta',
          appsflyerCampaign: 'retargeting',
          platform: 'ios',
          ignored: ' ',
        }),
      ).toEqual({
        anonymous_id: 'anon-1',
        session_id: 'session-1',
        landing_path: '/pricing',
        latest_landing_path: '/pricing',
        utm_source: 'newsletter',
        latest_utm_source: 'newsletter',
        initial_utm_source: 'google',
        utm_medium: 'cpc',
        latest_utm_medium: 'cpc',
        initial_utm_medium: 'cpc',
        utm_campaign: 'relaunch',
        latest_utm_campaign: 'relaunch',
        initial_utm_campaign: 'launch',
        utm_content: 'variant-b',
        latest_utm_content: 'variant-b',
        initial_utm_content: 'hero',
        utm_term: 'crm',
        latest_utm_term: 'crm',
        initial_utm_term: 'crm',
        gclid: 'gclid-latest',
        latest_gclid: 'gclid-latest',
        initial_gclid: 'gclid-initial',
        fbclid: 'fbclid-initial',
        latest_fbclid: 'fbclid-initial',
        initial_fbclid: 'fbclid-initial',
        msclkid: 'msclkid-initial',
        latest_msclkid: 'msclkid-initial',
        initial_msclkid: 'msclkid-initial',
        appsflyer_id: 'af-id',
        appsflyer_media_source: 'meta',
        appsflyer_campaign: 'retargeting',
        attribution_platform: 'ios',
      });
    });

    it('returns an empty map when attribution is missing or invalid', () => {
      expect(buildAttributionEventProperties(null)).toEqual({});
      expect(buildAttributionEventProperties('invalid')).toEqual({});
    });

    it('preserves boolean scalar values for known attribution fields', () => {
      expect(buildAttributionEventProperties({ anonymousId: false, sessionId: 123 })).toEqual({
        anonymous_id: false,
        session_id: 123,
      });
    });

    it('omits blank scalar strings before building event properties', () => {
      expect(buildAttributionEventProperties({
        anonymousId: '   ',
        sessionId: ' session-1 ',
      })).toEqual({
        session_id: 'session-1',
      });
    });
  });

  describe('buildAttributionSetOnceProperties', () => {
    it('builds only initial attribution properties', () => {
      expect(
        buildAttributionSetOnceProperties({
          landingPath: ' /welcome ',
          gclid: 'gclid-1',
          fbclid: 'fbclid-1',
          msclkid: 'msclkid-1',
          utmSource: 'google',
          utmMedium: 'cpc',
          utmCampaign: 'launch',
          utmContent: 'hero',
          utmTerm: 'crm',
          latestUtmSource: 'newsletter',
        }),
      ).toEqual({
        $initial_landing_path: '/welcome',
        $initial_gclid: 'gclid-1',
        initial_fbclid: 'fbclid-1',
        initial_msclkid: 'msclkid-1',
        initial_utm_source: 'google',
        initial_utm_medium: 'cpc',
        initial_utm_campaign: 'launch',
        initial_utm_content: 'hero',
        initial_utm_term: 'crm',
      });
    });

    it('returns an empty map when no set-once values are available', () => {
      expect(buildAttributionSetOnceProperties({ latestUtmSource: 'newsletter' })).toEqual({});
      expect(buildAttributionSetOnceProperties(undefined)).toEqual({});
    });
  });
});

describe('pickConsentedAttribution', () => {
  const payload = {
    anonymousId: 'visitor', utmSource: 'google', latestUtmTerm: 'crm', landingPath: '/signup?gclid=click#top',
    landingReferrer: 'https://news.example/post?mail=ada@example.com', gclid: 'click', latestFbclid: 'fb', appsflyerId: 'af', email: 'ada@example.com',
  };
  const analytics = {
    anonymousId: 'visitor', utmSource: 'google', latestUtmTerm: 'crm', landingPath: '/signup', landingReferrer: 'https://news.example/post',
  };
  const marketing = { gclid: 'click', latestFbclid: 'fb', appsflyerId: 'af' };

  it.each([
    [null, null],
    [{ analytics: false, marketing: false }, null],
    [{ analytics: true, marketing: false }, analytics],
    [{ analytics: false, marketing: true }, marketing],
    [{ analytics: true, marketing: true }, { ...analytics, ...marketing }],
  ])('with %o', (consent, expected) => {
    expect(pickConsentedAttribution(payload, consent)).toEqual(expected);
  });
});
