import { readEnv } from "./env";
import { isFirebaseConfigured } from "./leads/config";
import { countInFirestore, countInMemory, toRateLimitKey, type RateLimitEntry } from "./rateLimitStore";

interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

const DEFAULT_RATE_LIMIT_MAX = 6;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

const parseNumber = (value: string | undefined, fallback: number): number => {
  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const hasSameHost = (candidateUrl: string, requestUrl: string): boolean => {
  try {
    return new URL(candidateUrl).host === new URL(requestUrl).host;
  } catch {
    return false;
  }
};

export const isAllowedFormOrigin = (request: Request): boolean => {
  const origin = request.headers.get("origin");

  if (origin) {
    return hasSameHost(origin, request.url);
  }

  const referer = request.headers.get("referer");

  if (referer && hasSameHost(referer, request.url)) {
    return true;
  }

  const fetchSite = request.headers.get("sec-fetch-site");
  return fetchSite === "same-origin" || fetchSite === "same-site" || fetchSite === "none";
};

/**
 * Limits submissions per client and form. `clientAddress` must be Astro's `context.clientAddress`,
 * which the hosting platform sets, and not a value taken from a request header.
 *
 * If Firestore fails, the limit falls back to this instance's memory instead of refusing everyone
 * (which would lose leads) or allowing everyone (which would remove the protection).
 */
export const checkFormRateLimit = async (clientAddress: string, scope: string): Promise<RateLimitResult> => {
  const key = toRateLimitKey(clientAddress, scope);
  const window = {
    max: parseNumber(readEnv("FORM_RATE_LIMIT_MAX"), DEFAULT_RATE_LIMIT_MAX),
    windowMs: parseNumber(readEnv("FORM_RATE_LIMIT_WINDOW_MS"), DEFAULT_RATE_LIMIT_WINDOW_MS),
  };
  let entry: RateLimitEntry;

  try {
    entry = isFirebaseConfigured()
      ? await countInFirestore(key, window)
      : countInMemory(key, window);
  } catch (error) {
    console.error("Rate limit store failed, using the in-memory limit:", error);
    entry = countInMemory(key, window);
  }

  const allowed = entry.count <= window.max;
  return {
    allowed,
    retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil((entry.resetAt - Date.now()) / 1000)),
  };
};
