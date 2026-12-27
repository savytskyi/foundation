import { jest } from '@jest/globals';

jest.mock('../../services/posthogService', () => ({
  capturePostHogEvent: jest.fn(),
  isPostHogConfigured: jest.fn(() => true),
}));

const mockFindUser = jest.fn<() => Promise<unknown>>();
jest.mock('../../lib/database', () => ({ user: { findUnique: () => mockFindUser() } }));

import { capturePostHogEvent, isPostHogConfigured } from '../../services/posthogService';
import {
  buildAnalyticsInsertId,
  syncUserAnalyticsProfile,
  trackAuthenticatedUser,
  trackPurchaseCompleted,
} from '../../services/userAnalyticsService';

const mockCapturePostHogEvent = capturePostHogEvent as jest.MockedFunction<typeof capturePostHogEvent>;
const mockIsPostHogConfigured = isPostHogConfigured as jest.MockedFunction<typeof isPostHogConfigured>;

function storedAttribution(attribution: object, marketingConsent = true) {
  mockFindUser.mockResolvedValue({ analyticsConsent: true, marketingConsent, isDeleted: false, attribution });
}

describe('userAnalyticsService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCapturePostHogEvent.mockReset();
    mockIsPostHogConfigured.mockReset();
    mockIsPostHogConfigured.mockReturnValue(true);
    mockFindUser.mockReset();
    mockFindUser.mockResolvedValue({ analyticsConsent: true, marketingConsent: true, isDeleted: false });
  });

  it('merges landing anonymous visitors into the authenticated user profile', async () => {
    storedAttribution({ anonymousId: 'anon-1', landingPath: '/pricing', utmSource: 'google', latestGclid: 'gclid-123' });
    await syncUserAnalyticsProfile({
      id: 'user-1',
      attribution: {
        anonymousId: 'anon-1',
        landingPath: '/pricing',
        utmSource: 'google',
        latestGclid: 'gclid-123',
      },
    });

    expect(mockCapturePostHogEvent).toHaveBeenCalledWith({
      distinctId: 'user-1',
      event: '$identify',
      properties: {
        $anon_distinct_id: 'anon-1',
        $set: {
          anonymous_id: 'anon-1',
          landing_path: '/pricing',
          latest_landing_path: '/pricing',
          utm_source: 'google',
          latest_utm_source: 'google',
          initial_utm_source: 'google',
          gclid: 'gclid-123',
          latest_gclid: 'gclid-123',
        },
        $set_once: {
          $initial_landing_path: '/pricing',
          initial_utm_source: 'google',
        },
      },
    });
  });

  it('updates person properties without identify when no anonymous id exists', async () => {
    storedAttribution({ utmCampaign: 'launch-week' });
    await syncUserAnalyticsProfile({
      id: 'user-1',
      attribution: {
        utmCampaign: 'launch-week',
      },
    });

    expect(mockCapturePostHogEvent).toHaveBeenCalledWith({
      distinctId: 'user-1',
      event: 'user_profile_synced',
      properties: {
        $set: {
          utm_campaign: 'launch-week',
          latest_utm_campaign: 'launch-week',
          initial_utm_campaign: 'launch-week',
        },
        $set_once: {
          initial_utm_campaign: 'launch-week',
        },
      },
    });
  });

  it('keeps PostHog google attribution resolvable when only the latest gclid is available', async () => {
    storedAttribution({ latestGclid: 'gclid-latest' });
    await syncUserAnalyticsProfile({
      id: 'user-1',
      attribution: {
        latestGclid: 'gclid-latest',
      },
    });

    expect(mockCapturePostHogEvent).toHaveBeenCalledWith({
      distinctId: 'user-1',
      event: 'user_profile_synced',
      properties: {
        $set: {
          gclid: 'gclid-latest',
          latest_gclid: 'gclid-latest',
        },
      },
    });
  });

  it('does not sync an analytics profile when PostHog is disabled', async () => {
    mockIsPostHogConfigured.mockReturnValue(false);

    await syncUserAnalyticsProfile({
      id: 'user-1',
    });

    expect(mockCapturePostHogEvent).not.toHaveBeenCalled();
  });

  it('skips profile sync when there are no person or attribution properties', async () => {
    await syncUserAnalyticsProfile({
      id: 'user-1',
      attribution: {
        blank: '   ',
      },
    });

    expect(mockCapturePostHogEvent).not.toHaveBeenCalled();
  });

  it('syncs profile properties without identify when anonymous id already equals the user id', async () => {
    storedAttribution({ anonymousId: 'user-1' });
    await syncUserAnalyticsProfile({
      id: 'user-1',
      attribution: {
        anonymousId: 'user-1',
      },
    });

    expect(mockCapturePostHogEvent).toHaveBeenCalledWith({
      distinctId: 'user-1',
      event: 'user_profile_synced',
      properties: {
        $set: {
          anonymous_id: 'user-1',
        },
      },
    });
  });

  it('identifies anonymous users without empty mutation objects', async () => {
    storedAttribution({ anonymousId: 'anon-1' });
    await syncUserAnalyticsProfile({
      id: 'user-1',
      attribution: {
        anonymousId: 'anon-1',
      },
    });

    expect(mockCapturePostHogEvent).toHaveBeenCalledWith({
      distinctId: 'user-1',
      event: '$identify',
      properties: {
        $anon_distinct_id: 'anon-1',
        $set: {
          anonymous_id: 'anon-1',
        },
      },
    });
  });

  it.each([
    ['was never asked', { analyticsConsent: null, marketingConsent: null, isDeleted: false }],
    ['agreed only to marketing', { analyticsConsent: false, marketingConsent: true, isDeleted: false }],
    ['is deleted', { analyticsConsent: true, marketingConsent: true, isDeleted: true }],
    ['does not exist', null],
  ])('sends nothing about a user who %s', async (_name, stored) => {
    mockFindUser.mockResolvedValue(stored);
    const user = { id: 'user-1', attribution: { anonymousId: 'anon-1', utmSource: 'google' } };

    await syncUserAnalyticsProfile(user);
    await trackAuthenticatedUser({ user, authMethod: 'email', isNewUser: true });
    await trackPurchaseCompleted({
      user, purchaseKind: 'one_time', provider: 'stripe', productId: 'p', productName: 'P', priceCents: 1, currency: 'USD',
    });

    expect(mockCapturePostHogEvent).not.toHaveBeenCalled();
  });

  it('leaves out advertising IDs without marketing consent, also those stored earlier', async () => {
    storedAttribution({ utmSource: 'google', gclid: 'click', appsflyerId: 'af' }, false);

    await trackAuthenticatedUser({
      user: { id: 'user-1', attribution: { utmSource: 'google', gclid: 'click', appsflyerId: 'af' } },
      authMethod: 'email',
      isNewUser: false,
    });

    expect(JSON.stringify(mockCapturePostHogEvent.mock.calls)).toContain('google');
    expect(JSON.stringify(mockCapturePostHogEvent.mock.calls)).not.toMatch(/click|"af"/);
  });

  it('logs and swallows PostHog profile sync failures', async () => {
    storedAttribution({ utmSource: 'google' });
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    const error = new Error('PostHog unavailable');
    mockCapturePostHogEvent.mockRejectedValue(error);

    await syncUserAnalyticsProfile({
      id: 'user-1',
      attribution: { utmSource: 'google' },
    });

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      'Failed to sync PostHog user profile:',
      error,
    );
    consoleErrorSpy.mockRestore();
  });

  it('tracks signup events with attribution context', async () => {
    storedAttribution({ anonymousId: 'anon-1', utmSource: 'google', gclid: 'gclid-initial', latestGclid: 'gclid-latest' });
    await trackAuthenticatedUser({
      user: {
        id: 'user-1',
        attribution: {
          anonymousId: 'anon-1',
          utmSource: 'google',
          gclid: 'gclid-initial',
          latestGclid: 'gclid-latest',
        },
      },
      authMethod: 'google',
      isNewUser: true,
    });

    expect(mockCapturePostHogEvent).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        distinctId: 'user-1',
        event: '$identify',
      }),
    );
    expect(mockCapturePostHogEvent).toHaveBeenNthCalledWith(2, {
      distinctId: 'user-1',
      event: 'signup_success',
      properties: expect.objectContaining({
        auth_method: 'google',
        is_new_user: true,
        anonymous_id: 'anon-1',
        utm_source: 'google',
        gclid: 'gclid-latest',
        initial_gclid: 'gclid-initial',
      }),
    });
  });

  it('tracks login events without profile mutation properties when no profile data exists', async () => {
    await trackAuthenticatedUser({
      user: {
        id: 'user-1',
      },
      authMethod: 'email',
      isNewUser: false,
    });

    expect(mockCapturePostHogEvent).toHaveBeenCalledTimes(1);
    expect(mockCapturePostHogEvent).toHaveBeenCalledWith({
      distinctId: 'user-1',
      event: 'login_success',
      properties: {
        auth_method: 'email',
        is_new_user: false,
      },
    });
  });

  it('logs and swallows authenticated-user analytics failures', async () => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    const error = new Error('PostHog unavailable');
    mockCapturePostHogEvent.mockRejectedValue(error);

    await trackAuthenticatedUser({
      user: {
        id: 'user-1',
      },
      authMethod: 'email',
      isNewUser: false,
    });

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      'Failed to track authenticated user analytics:',
      error,
    );
    consoleErrorSpy.mockRestore();
  });

  it.each([['USD', 9.99], ['JPY', 999]])('tracks %s purchases with profile attribution and a stable insert id', async (currency, price) => {
    storedAttribution({ anonymousId: 'anon-1', utmSource: 'google', gclid: 'gclid-initial', latestGclid: 'gclid-latest' });
    await trackPurchaseCompleted({
      user: {
        id: 'user-1',
        attribution: {
          anonymousId: 'anon-1',
          utmSource: 'google',
          gclid: 'gclid-initial',
          latestGclid: 'gclid-latest',
        },
      },
      insertId: buildAnalyticsInsertId('purchase', 'subscription', 'stripe', 'pi_123'),
      purchaseKind: 'subscription',
      provider: 'stripe',
      productId: 'plan-1',
      providerProductId: 'price_123',
      productName: 'Pro Monthly',
      priceCents: 999,
      currency,
      duration: 'month',
      planId: 'plan-1',
      subscriptionId: 'subscription-1',
    });

    expect(mockCapturePostHogEvent).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        distinctId: 'user-1',
        event: '$identify',
      }),
    );
    expect(mockCapturePostHogEvent).toHaveBeenNthCalledWith(2, {
      distinctId: 'user-1',
      event: 'purchase_completed',
      properties: expect.objectContaining({
        $insert_id: 'purchase:subscription:stripe:pi_123',
        purchase_kind: 'subscription',
        provider: 'stripe',
        product_id: 'plan-1',
        provider_product_id: 'price_123',
        product_name: 'Pro Monthly',
        price,
        price_cents: 999,
        currency,
        duration: 'month',
        plan_id: 'plan-1',
        subscription_id: 'subscription-1',
        anonymous_id: 'anon-1',
        gclid: 'gclid-latest',
        initial_gclid: 'gclid-initial',
      }),
    });
  });

  it('uses current account attribution for delayed purchase events', async () => {
    storedAttribution({ utmSource: 'google', gclid: 'gclid-initial', latestGclid: 'gclid-latest' });
    await trackPurchaseCompleted({
      user: {
        id: 'user-1',
        attribution: {
          utmSource: 'google',
          gclid: 'gclid-initial',
          latestGclid: 'gclid-latest',
        },
      },
      attribution: {
        utmSource: 'google',
      },
      purchaseKind: 'one_time',
      provider: 'stripe',
      productId: 'credits-1',
      productName: 'Credits',
      priceCents: 500,
      currency: 'USD',
    });

    expect(mockCapturePostHogEvent).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        event: 'purchase_completed',
        properties: expect.objectContaining({
          gclid: 'gclid-latest',
          initial_gclid: 'gclid-initial',
        }),
      }),
    );
  });

  it('tracks one-time purchases with optional purchase fields omitted cleanly', async () => {
    await trackPurchaseCompleted({
      user: {
        id: 'user-1',
      },
      purchaseKind: 'one_time',
      provider: 'apple_iap',
      productId: 'credits-1',
      providerProductId: null,
      productName: 'Credits',
      priceCents: 500,
      currency: ' USD ',
      duration: null,
      planId: null,
      subscriptionId: null,
      isConsumable: true,
      value: 50,
    });

    expect(mockCapturePostHogEvent).toHaveBeenCalledTimes(1);
    expect(mockCapturePostHogEvent).toHaveBeenCalledWith({
      distinctId: 'user-1',
      event: 'purchase_completed',
      properties: {
        $insert_id: undefined,
        purchase_kind: 'one_time',
        provider: 'apple_iap',
        product_id: 'credits-1',
        provider_product_id: undefined,
        product_name: 'Credits',
        price: 5,
        price_cents: 500,
        currency: 'USD',
        duration: undefined,
        plan_id: undefined,
        subscription_id: undefined,
        is_consumable: true,
        value: 50,
      },
    });
  });

  it('does not track purchases when PostHog is disabled', async () => {
    mockIsPostHogConfigured.mockReturnValue(false);

    await trackPurchaseCompleted({
      user: { id: 'user-1' },
      purchaseKind: 'one_time',
      provider: 'stripe',
      productId: 'credits-1',
      productName: 'Credits',
      priceCents: 500,
      currency: 'USD',
    });

    expect(mockCapturePostHogEvent).not.toHaveBeenCalled();
  });

  it('logs and swallows purchase analytics failures', async () => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    const error = new Error('PostHog unavailable');
    mockCapturePostHogEvent.mockRejectedValue(error);

    await trackPurchaseCompleted({
      user: {
        id: 'user-1',
      },
      purchaseKind: 'subscription',
      provider: 'stripe',
      productId: 'plan-1',
      productName: 'Pro Monthly',
      priceCents: 999,
      currency: 'USD',
    });

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      'Failed to track purchase completed analytics:',
      error,
    );
    consoleErrorSpy.mockRestore();
  });

  it('builds analytics insert ids from non-empty parts', () => {
    expect(buildAnalyticsInsertId(' purchase ', '', null, 'stripe', 123)).toBe(
      'purchase:stripe:123',
    );
    expect(buildAnalyticsInsertId(Number.POSITIVE_INFINITY, '', null, undefined)).toBeUndefined();
  });

  it('does nothing when PostHog is disabled', async () => {
    mockIsPostHogConfigured.mockReturnValue(false);

    await trackAuthenticatedUser({
      user: { id: 'user-1' },
      authMethod: 'email',
      isNewUser: false,
    });

    expect(mockCapturePostHogEvent).not.toHaveBeenCalled();
  });
});
