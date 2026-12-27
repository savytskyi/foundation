import { randomId } from '../utils/randomId';
import { withoutQuery } from '../utils/privateText';
import { allows } from './consent';

export type Attribution = Record<string, string>;

const STORAGE_KEY = 'template-react-app.attribution';
/** Written by earlier versions, which did not ask. */
const OLD_SESSION_KEY = 'template-react-app.analytics-session';

const CAMPAIGN = { utmSource: 'utm_source', utmMedium: 'utm_medium', utmCampaign: 'utm_campaign', utmContent: 'utm_content', utmTerm: 'utm_term' };
const CLICK_IDS = { gclid: 'gclid', fbclid: 'fbclid', msclkid: 'msclkid' };
const MARKETING_FIELD = /clid|clkid/i;

/** How this page was reached. Only in memory: it is stored once somebody agrees, and else forgotten with the page. */
let landing: Attribution = {};
/** Used when the browser blocks storage. */
let unsaved: Attribution | null = null;

const latest = (field: string) => `latest${field[0].toUpperCase()}${field.slice(1)}`;

/** The part of the fields that the current choice covers. */
function pickAllowed(fields: Record<string, unknown>): Attribution {
  return Object.fromEntries(
    Object.entries(fields).filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === 'string' && entry[1] !== '' && allows(MARKETING_FIELD.test(entry[0]) ? 'marketing' : 'analytics'),
    ),
  );
}

export function captureLanding() {
  const { pathname, searchParams } = new URL(window.location.href);
  const campaign = Object.entries({ ...CAMPAIGN, ...CLICK_IDS }).map(([field, name]) => [field, searchParams.get(name)?.trim()]);

  landing = Object.fromEntries(
    [...campaign, ['landingPath', withoutQuery(pathname)], ['landingReferrer', withoutQuery(document.referrer)]].filter(
      ([, value]) => value,
    ),
  ) as Attribution;
}

function readStored(): Attribution {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null');
    return pickAllowed((value ?? unsaved ?? {}) as Attribution);
  } catch {
    return pickAllowed(unsaved ?? {});
  }
}

function store(attribution: Attribution | null) {
  unsaved = attribution;

  try {
    window.localStorage.removeItem(OLD_SESSION_KEY);
    window.localStorage.removeItem(STORAGE_KEY);
    if (attribution) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(attribution));
    }
  } catch {
    // Kept in memory.
  }
}

/** Stores what the current choice allows, and deletes the rest. */
export function applyAttribution() {
  const stored = readStored();
  const current = pickAllowed(landing);
  const next: Attribution = { ...current, ...stored }; // The first visit stays the first.

  for (const field of Object.keys({ ...CAMPAIGN, ...CLICK_IDS })) {
    if (current[field]) {
      next[latest(field)] = current[field];
      if (allows('analytics')) {
        next.latestLandingPath = landing.landingPath;
      }
    }
  }

  if (allows('analytics')) {
    const now = new Date().toISOString();
    next.anonymousId ??= randomId();
    next.sessionId ??= randomId();
    next.platform = 'web';
    next.capturedAt ??= now;
    next.updatedAt = now;
  }

  store(Object.keys(next).length > 0 ? next : null);
}

export function forgetLanding() {
  landing = {};
}

/** On logout: the next person at this browser starts as somebody new. */
export function forgetAttribution() {
  forgetLanding();
  store(null);
}

/** What the API may be told, or undefined when there is nothing or nobody agreed. */
export function getAttribution(): Attribution | undefined {
  const attribution = readStored();
  return Object.keys(attribution).length > 0 ? attribution : undefined;
}

const defined = (properties: Record<string, string | undefined>) =>
  Object.fromEntries(Object.entries(properties).filter(([, value]) => value !== undefined)) as Attribution;

/** The properties under the names used in PostHog and Firebase. */
export function getAttributionProperties() {
  const state = readStored();
  const fields = Object.entries({ landingPath: 'landing_path', ...CAMPAIGN, ...CLICK_IDS });

  return {
    ids: defined({ anonymous_id: state.anonymousId, session_id: state.sessionId }),
    current: defined(
      Object.fromEntries(
        fields.flatMap(([field, name]) => {
          const value = state[latest(field)] ?? state[field];
          return [[name, value], [`latest_${name}`, value]];
        }),
      ),
    ),
    initial: defined(Object.fromEntries(fields.map(([field, name]) => [`initial_${name}`, state[field]]))),
  };
}
