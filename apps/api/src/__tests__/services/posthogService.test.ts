import { jest } from '@jest/globals';
import {
  capturePostHogEvent,
  isPostHogConfigured,
} from '../../services/posthogService';

describe('posthogService', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.POSTHOG_API_KEY;
    delete process.env.POSTHOG_HOST;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    delete process.env.POSTHOG_API_KEY;
    delete process.env.POSTHOG_HOST;
  });

  it('does nothing when PostHog is not configured', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    expect(isPostHogConfigured()).toBe(false);

    await capturePostHogEvent({
      distinctId: 'anon-1',
      event: 'login_success',
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('captures events with sanitized payloads', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.POSTHOG_API_KEY = 'phc_test';
    process.env.POSTHOG_HOST = 'https://app.posthog.test///';

    await capturePostHogEvent({
      distinctId: 'user-1',
      event: ' Login Success ',
      properties: {
        auth_method: ' email ',
        ignored: Number.NaN,
        nested: {
          campaign: ' spring ',
        },
      },
      timestamp: '2026-01-01T00:00:00.000Z',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://app.posthog.test/capture/',
      expect.objectContaining({ method: 'POST' }),
    );

    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);
    expect(body).toEqual({
      api_key: 'phc_test',
      event: 'login_success',
      properties: {
        distinct_id: 'user-1',
        source_app: 'express-typescript-app',
        auth_method: 'email',
        nested: {
          campaign: 'spring',
        },
      },
      timestamp: '2026-01-01T00:00:00.000Z',
    });
  });

  it('uses the default host and fallback event name when the input is blank', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.POSTHOG_API_KEY = 'phc_test';

    await capturePostHogEvent({
      distinctId: 'user-1',
      event: '   ',
      properties: {
        keep: true,
        ignored: '   ',
      },
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://us.i.posthog.com/capture/',
      expect.objectContaining({ method: 'POST' }),
    );

    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);
    expect(body.event).toBe('event');
    expect(body.properties).toEqual({
      distinct_id: 'user-1',
      source_app: 'express-typescript-app',
      keep: true,
    });
    expect(typeof body.timestamp).toBe('string');
  });

  it('falls back to the generic event name when sanitization removes every character', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.POSTHOG_API_KEY = 'phc_test';

    await capturePostHogEvent({
      distinctId: 'user-1',
      event: '!!!',
      properties: {
        emptyArray: [' ', null],
        emptyObject: {
          skipped: '',
        },
      },
    });

    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);
    expect(body.event).toBe('event');
    expect(body.properties).toEqual({
      distinct_id: 'user-1',
      source_app: 'express-typescript-app',
    });
  });

  it('sanitizes arrays and nested objects while preserving valid scalars', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.POSTHOG_API_KEY = 'phc_test';

    await capturePostHogEvent({
      distinctId: 'user-1',
      event: 'checkout completed',
      properties: {
        is_new_user: false,
        credits_remaining: 0,
        tags: [' first ', ' ', null, false, 0, { keep: ' value ', skip: '', ' ': 'ignored' }, [' nested ', ' ']],
        metadata: {
          campaign: ' spring ',
          empty: '',
          nested: {
            enabled: true,
            ignored: null,
          },
          ' ': 'ignored',
        },
        ignored: null,
      },
    });

    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);
    expect(body.properties).toEqual({
      distinct_id: 'user-1',
      source_app: 'express-typescript-app',
      is_new_user: false,
      credits_remaining: 0,
      tags: ['first', false, 0, { keep: 'value' }, ['nested']],
      metadata: {
        campaign: 'spring',
        nested: {
          enabled: true,
        },
      },
    });
  });

  it('preserves PostHog special event names', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.POSTHOG_API_KEY = 'phc_test';

    await capturePostHogEvent({
      distinctId: 'user-1',
      event: ' $identify ',
      properties: {
        $anon_distinct_id: 'anon-1',
      },
    });

    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);
    expect(body.event).toBe('$identify');
  });

  it('throws when PostHog rejects the event', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: false, status: 500 });
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.POSTHOG_API_KEY = 'phc_test';

    await expect(
      capturePostHogEvent({
        distinctId: 'user-1',
        event: 'signup_success',
      }),
    ).rejects.toThrow('PostHog capture failed with status 500.');
  });

  it('times out slow PostHog requests', async () => {
    const timeoutError = new Error('Timed out');
    timeoutError.name = 'TimeoutError';
    const fetchMock = jest.fn().mockRejectedValue(timeoutError);
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.POSTHOG_API_KEY = 'phc_test';

    await expect(
      capturePostHogEvent({
        distinctId: 'user-1',
        event: 'login_success',
      }),
    ).rejects.toThrow('PostHog capture timed out after 3000ms.');

    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeDefined();
  });

  it('omits the timeout signal when AbortSignal timeout support is unavailable', async () => {
    const originalAbortSignal = global.AbortSignal;
    const fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock as unknown as typeof fetch;
    process.env.POSTHOG_API_KEY = 'phc_test';
    Object.defineProperty(global, 'AbortSignal', {
      configurable: true,
      value: undefined,
    });

    try {
      await capturePostHogEvent({
        distinctId: 'user-1',
        event: 'login_success',
      });
    } finally {
      Object.defineProperty(global, 'AbortSignal', {
        configurable: true,
        value: originalAbortSignal,
      });
    }

    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeUndefined();
  });
});
