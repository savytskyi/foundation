type PostHogScalar = string | number | boolean;
type PostHogValue = PostHogScalar | PostHogValue[] | { [key: string]: PostHogValue };

interface CapturePostHogEventInput {
  distinctId: string;
  event: string;
  properties?: Record<string, unknown>;
  timestamp?: string;
}

const DEFAULT_POSTHOG_HOST = 'https://us.i.posthog.com';
const POSTHOG_CAPTURE_TIMEOUT_MS = 3000;

function normalizeHost(value: string | undefined): string {
  const normalizedValue = value?.trim().replace(/\/+$/, '');
  return normalizedValue || DEFAULT_POSTHOG_HOST;
}

function sanitizeEventName(value: string): string {
  const normalizedValue = value.trim();

  if (!normalizedValue) {
    return 'event';
  }

  if (normalizedValue.startsWith('$')) {
    return normalizedValue;
  }

  return normalizedValue
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'event';
}

function sanitizePropertyValue(value: unknown): PostHogValue | undefined {
  if (typeof value === 'string') {
    const normalizedValue = value.trim();
    return normalizedValue ? normalizedValue : undefined;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }

  if (typeof value === 'boolean') {
    return value;
  }

  if (Array.isArray(value)) {
    const normalizedValue = value
      .map((entry) => sanitizePropertyValue(entry))
      .filter((entry): entry is PostHogValue => entry !== undefined);

    return normalizedValue.length > 0 ? normalizedValue : undefined;
  }

  if (value && typeof value === 'object') {
    const normalizedEntries = Object.entries(value as Record<string, unknown>)
      .map(([key, entryValue]) => {
        const normalizedKey = key.trim();
        const normalizedValue = sanitizePropertyValue(entryValue);

        if (!normalizedKey || normalizedValue === undefined) {
          return null;
        }

        return [normalizedKey, normalizedValue] as const;
      })
      .filter((entry): entry is readonly [string, PostHogValue] => entry !== null);

    return normalizedEntries.length > 0
      ? Object.fromEntries(normalizedEntries)
      : undefined;
  }

  return undefined;
}

function sanitizeProperties(
  properties: Record<string, unknown>,
): Record<string, PostHogValue> {
  return Object.fromEntries(
    Object.entries(properties)
      .map(([key, value]) => {
        const normalizedKey = key.trim();
        const normalizedValue = sanitizePropertyValue(value);

        if (!normalizedKey || normalizedValue === undefined) {
          return null;
        }

        return [normalizedKey, normalizedValue] as const;
      })
      .filter((entry): entry is readonly [string, PostHogValue] => entry !== null),
  );
}

export function isPostHogConfigured(): boolean {
  return Boolean(process.env.POSTHOG_API_KEY?.trim());
}

export async function capturePostHogEvent({
  distinctId,
  event,
  properties = {},
  timestamp = new Date().toISOString(),
}: CapturePostHogEventInput): Promise<void> {
  const apiKey = process.env.POSTHOG_API_KEY?.trim();

  if (!apiKey) {
    return;
  }

  try {
    const response = await fetch(`${normalizeHost(process.env.POSTHOG_HOST)}/capture/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({
        api_key: apiKey,
        event: sanitizeEventName(event),
        properties: {
          distinct_id: distinctId,
          source_app: 'express-typescript-app',
          ...sanitizeProperties(properties),
        },
        timestamp,
      }),
      signal:
        typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
          ? AbortSignal.timeout(POSTHOG_CAPTURE_TIMEOUT_MS)
          : undefined,
    });

    if (!response.ok) {
      throw new Error(`PostHog capture failed with status ${response.status}.`);
    }
  } catch (error) {
    if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      throw new Error(`PostHog capture timed out after ${POSTHOG_CAPTURE_TIMEOUT_MS}ms.`);
    }

    throw error;
  }
}
