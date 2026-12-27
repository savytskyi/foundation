import type { Consent } from '../utils/consent';

type JsonPrimitive = string | number | boolean | null;
type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
type JsonObject = { [key: string]: JsonValue };

type AttributionScalar = string | number | boolean;

function trimScalar(value: unknown): AttributionScalar | undefined {
  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number') {
    return value;
  }

  if (typeof value === 'boolean') {
    return value;
  }

  return undefined;
}

function readAttributionScalar(
  payload: AttributionPayload | null,
  key: string,
): AttributionScalar | undefined {
  if (!payload) {
    return undefined;
  }

  return trimScalar(payload[key]);
}

function buildScalarMap(
  entries: Record<string, AttributionScalar | undefined>,
): Record<string, AttributionScalar> {
  return Object.fromEntries(
    Object.entries(entries).filter(
      (entry): entry is [string, AttributionScalar] => entry[1] !== undefined,
    ),
  );
}

function sanitizeAttributionValue(value: unknown): JsonValue | undefined {
  if (value === null) {
    return null;
  }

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
    const sanitizedItems = value
      .map((item) => sanitizeAttributionValue(item))
      .filter((item): item is JsonValue => item !== undefined);

    return sanitizedItems.length > 0 ? sanitizedItems : undefined;
  }

  if (typeof value === 'object') {
    const sanitizedEntries = Object.entries(value as Record<string, unknown>)
      .map(([key, entryValue]) => {
        const sanitizedValue = sanitizeAttributionValue(entryValue);
        if (sanitizedValue === undefined) {
          return null;
        }

        return [key, sanitizedValue] as const;
      })
      .filter((entry): entry is readonly [string, JsonValue] => entry !== null);

    return sanitizedEntries.length > 0
      ? Object.fromEntries(sanitizedEntries)
      : undefined;
  }

  return undefined;
}

export type AttributionPayload = JsonObject;

export function sanitizeAttributionPayload(
  value: unknown,
): AttributionPayload | null {
  const sanitizedValue = sanitizeAttributionValue(value);

  if (!sanitizedValue || Array.isArray(sanitizedValue) || typeof sanitizedValue !== 'object') {
    return null;
  }

  return sanitizedValue as AttributionPayload;
}

const PATH_FIELDS = /^(l|latestL)anding(Path|Referrer)$/;
const ANALYTICS_FIELDS = /^(anonymousId|sessionId|platform|capturedAt|updatedAt|(l|latestL)anding(Path|Referrer)|(utm|latestUtm|initialUtm)(Source|Medium|Campaign|Content|Term))$/;
const MARKETING_FIELDS = /^(gclid|fbclid|msclkid|(latest|initial)(Gclid|Fbclid|Msclkid)|appsflyer\w*)$/;

/**
 * The part of a payload that the user agreed to. Unknown fields go, and so does the query of a path: it repeats
 * campaign and click IDs, and can hold anything else.
 */
export function pickConsentedAttribution(
  value: unknown,
  consent: Consent | null,
): AttributionPayload | null {
  const payload = sanitizeAttributionPayload(value);
  if (!payload || !consent) {
    return null;
  }

  return sanitizeAttributionPayload(Object.fromEntries(
    Object.entries(payload)
      .filter(([key, entry]) =>
        ['string', 'number', 'boolean'].includes(typeof entry)
        && ((consent.analytics && ANALYTICS_FIELDS.test(key)) || (consent.marketing && MARKETING_FIELDS.test(key))))
      .map(([key, entry]) => [key, PATH_FIELDS.test(key) ? String(entry).replace(/[?#].*$/s, '') : entry]),
  ));
}

export function mergeAttributionPayload(
  currentValue: unknown,
  nextValue: unknown,
): AttributionPayload | null {
  const currentPayload = sanitizeAttributionPayload(currentValue);
  const nextPayload = sanitizeAttributionPayload(nextValue);

  if (!currentPayload) {
    return nextPayload;
  }

  if (!nextPayload) {
    return currentPayload;
  }

  return {
    ...currentPayload,
    ...nextPayload,
  };
}

export function copyAttributionPayload(
  value: unknown,
): AttributionPayload | undefined {
  return sanitizeAttributionPayload(value) ?? undefined;
}

export function getAttributionAnonymousId(
  value: unknown,
): string | undefined {
  const payload = sanitizeAttributionPayload(value);
  const anonymousId = readAttributionScalar(payload, 'anonymousId');
  return typeof anonymousId === 'string' ? anonymousId : undefined;
}

export function buildAttributionEventProperties(
  value: unknown,
): Record<string, AttributionScalar> {
  const payload = sanitizeAttributionPayload(value);

  if (!payload) {
    return {};
  }

  const latestLandingPath = readAttributionScalar(payload, 'latestLandingPath');
  const landingPath = readAttributionScalar(payload, 'landingPath');
  const latestUtmSource = readAttributionScalar(payload, 'latestUtmSource');
  const utmSource = readAttributionScalar(payload, 'utmSource');
  const latestUtmMedium = readAttributionScalar(payload, 'latestUtmMedium');
  const utmMedium = readAttributionScalar(payload, 'utmMedium');
  const latestUtmCampaign = readAttributionScalar(payload, 'latestUtmCampaign');
  const utmCampaign = readAttributionScalar(payload, 'utmCampaign');
  const latestUtmContent = readAttributionScalar(payload, 'latestUtmContent');
  const utmContent = readAttributionScalar(payload, 'utmContent');
  const latestUtmTerm = readAttributionScalar(payload, 'latestUtmTerm');
  const utmTerm = readAttributionScalar(payload, 'utmTerm');
  const latestGclid = readAttributionScalar(payload, 'latestGclid');
  const gclid = readAttributionScalar(payload, 'gclid');
  const latestFbclid = readAttributionScalar(payload, 'latestFbclid');
  const fbclid = readAttributionScalar(payload, 'fbclid');
  const latestMsclkid = readAttributionScalar(payload, 'latestMsclkid');
  const msclkid = readAttributionScalar(payload, 'msclkid');

  return buildScalarMap({
    anonymous_id: readAttributionScalar(payload, 'anonymousId'),
    session_id: readAttributionScalar(payload, 'sessionId'),
    landing_path: landingPath,
    latest_landing_path: latestLandingPath ?? landingPath,
    utm_source: latestUtmSource ?? utmSource,
    latest_utm_source: latestUtmSource ?? utmSource,
    initial_utm_source: utmSource,
    utm_medium: latestUtmMedium ?? utmMedium,
    latest_utm_medium: latestUtmMedium ?? utmMedium,
    initial_utm_medium: utmMedium,
    utm_campaign: latestUtmCampaign ?? utmCampaign,
    latest_utm_campaign: latestUtmCampaign ?? utmCampaign,
    initial_utm_campaign: utmCampaign,
    utm_content: latestUtmContent ?? utmContent,
    latest_utm_content: latestUtmContent ?? utmContent,
    initial_utm_content: utmContent,
    utm_term: latestUtmTerm ?? utmTerm,
    latest_utm_term: latestUtmTerm ?? utmTerm,
    initial_utm_term: utmTerm,
    gclid: latestGclid ?? gclid,
    latest_gclid: latestGclid ?? gclid,
    initial_gclid: gclid,
    fbclid: latestFbclid ?? fbclid,
    latest_fbclid: latestFbclid ?? fbclid,
    initial_fbclid: fbclid,
    msclkid: latestMsclkid ?? msclkid,
    latest_msclkid: latestMsclkid ?? msclkid,
    initial_msclkid: msclkid,
    appsflyer_id: readAttributionScalar(payload, 'appsflyerId'),
    appsflyer_media_source: readAttributionScalar(payload, 'appsflyerMediaSource'),
    appsflyer_campaign: readAttributionScalar(payload, 'appsflyerCampaign'),
    attribution_platform: readAttributionScalar(payload, 'platform'),
  });
}

export function buildAttributionSetOnceProperties(
  value: unknown,
): Record<string, AttributionScalar> {
  const payload = sanitizeAttributionPayload(value);

  if (!payload) {
    return {};
  }

  return buildScalarMap({
    $initial_landing_path: readAttributionScalar(payload, 'landingPath'),
    $initial_gclid: readAttributionScalar(payload, 'gclid'),
    initial_fbclid: readAttributionScalar(payload, 'fbclid'),
    initial_msclkid: readAttributionScalar(payload, 'msclkid'),
    initial_utm_source: readAttributionScalar(payload, 'utmSource'),
    initial_utm_medium: readAttributionScalar(payload, 'utmMedium'),
    initial_utm_campaign: readAttributionScalar(payload, 'utmCampaign'),
    initial_utm_content: readAttributionScalar(payload, 'utmContent'),
    initial_utm_term: readAttributionScalar(payload, 'utmTerm'),
  });
}
