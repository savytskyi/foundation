import type { AttributionRecord } from '../../api/types';

type AttributionItem = {
  label: string;
  value: string;
};

const ATTRIBUTION_FIELDS: Array<{ label: string; keys: string[] }> = [
  { label: 'Ads Network', keys: ['appsflyerMediaSource', 'latestUtmSource', 'utmSource'] },
  { label: 'Campaign', keys: ['appsflyerCampaign', 'latestUtmCampaign', 'utmCampaign'] },
  { label: 'UTM Source', keys: ['latestUtmSource', 'utmSource'] },
  { label: 'UTM Medium', keys: ['latestUtmMedium', 'utmMedium'] },
  { label: 'UTM Campaign', keys: ['latestUtmCampaign', 'utmCampaign'] },
  { label: 'UTM Content', keys: ['latestUtmContent', 'utmContent'] },
  { label: 'UTM Term', keys: ['latestUtmTerm', 'utmTerm'] },
  { label: 'Platform', keys: ['platform'] },
  { label: 'Landing Path', keys: ['latestLandingPath', 'landingPath'] },
  { label: 'GCLID', keys: ['latestGclid', 'gclid'] },
  { label: 'FBCLID', keys: ['latestFbclid', 'fbclid'] },
  { label: 'MSCLKID', keys: ['latestMsclkid', 'msclkid'] },
  { label: 'Anonymous ID', keys: ['anonymousId'] },
  { label: 'Session ID', keys: ['sessionId'] },
];

function formatAttributionScalar(value: string | number | boolean | null): string | null {
  if (value === null) {
    return 'null';
  }

  if (typeof value === 'string') {
    return value.trim() || null;
  }

  return String(value);
}

function readAttributionScalar(attribution: AttributionRecord | null, keys: string[]): string | null {
  if (!attribution) {
    return null;
  }

  for (const key of keys) {
    const value = attribution[key];
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null) {
      const formattedValue = formatAttributionScalar(value);
      if (formattedValue) {
        return formattedValue;
      }
    }
  }

  return null;
}

export function buildAttributionItems(attribution: AttributionRecord | null): AttributionItem[] {
  return ATTRIBUTION_FIELDS.flatMap((field) => {
    const value = readAttributionScalar(attribution, field.keys);
    return value ? [{ label: field.label, value }] : [];
  });
}
