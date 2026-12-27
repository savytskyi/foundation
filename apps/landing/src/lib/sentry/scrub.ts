import type { ErrorEvent } from "@sentry/browser";

const withoutQuery = (url: string): string => url.replace(/[?#].*$/s, "");

/** Error texts repeat what a visitor typed. */
const scrubText = (value: string): string =>
  value
    .replace(/((?:https?:\/)?\/[^\s"'<>?#]*)[?#][^\s"'<>]*/g, "$1")
    .replace(/[^\s@"'<>(),:;=/]+@[^\s@"'<>(),:;/]+\.[a-z]{2,}/gi, "[email]")
    .replace(/\+\d[\d\s().-]{6,}\d/g, "[phone]");

const scrub = (value: unknown, depth = 0): unknown => {
  if (typeof value === "string") {
    return scrubText(value);
  }
  if (typeof value !== "object" || value === null || depth >= 10) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((entry) => scrub(entry, depth + 1));
  }
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, scrub(entry, depth + 1)]));
};

/**
 * The last step before a report leaves. The SDKs add the request by themselves: on a server with its body,
 * which is a contact form here, in a browser with the full address.
 */
export const scrubEvent = (event: ErrorEvent): ErrorEvent => {
  const { request, ...rest } = event;
  delete rest.user;

  return {
    ...(scrub(rest) as ErrorEvent),
    ...(request ? { request: { method: request.method, url: withoutQuery(request.url ?? "") } } : {}),
  };
};
