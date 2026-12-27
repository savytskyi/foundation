/** Optional purposes. Running the service, billing, security and error reports do not depend on them. */
export type Consent = { analytics: boolean; marketing: boolean };

/** Null when the user was never asked. That counts as no consent. */
export function readConsent(
  user: { analyticsConsent?: boolean | null; marketingConsent?: boolean | null },
): Consent | null {
  return typeof user.analyticsConsent === 'boolean' || typeof user.marketingConsent === 'boolean'
    ? { analytics: user.analyticsConsent === true, marketing: user.marketingConsent === true }
    : null;
}
