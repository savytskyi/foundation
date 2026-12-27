export interface Consent {
  analytics: boolean;
  marketing: boolean;
}

export const CONSENT_STORAGE_KEY = "landing-template:consent";
export const CONSENT_CHANGED_EVENT = "site:consent-changed";
/** Raise this when the purposes or providers change, so that visitors are asked again. */
export const CONSENT_VERSION = 2;

/** Used when the browser blocks storage: the choice then lasts until the page is left. */
let unsavedConsent: Consent | null = null;

/** The visitor's choice, or null if there is none. No choice means no consent. */
export const readConsent = (): Consent | null => {
  try {
    const value = JSON.parse(window.localStorage.getItem(CONSENT_STORAGE_KEY) ?? "null");

    if (value?.version === CONSENT_VERSION && typeof value.analytics === "boolean" && typeof value.marketing === "boolean") {
      return { analytics: value.analytics, marketing: value.marketing };
    }
  } catch {
    // Storage is blocked or the value is damaged.
  }

  return unsavedConsent;
};

export const saveConsent = ({ analytics, marketing }: Consent): void => {
  unsavedConsent = null;

  try {
    window.localStorage.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify({ version: CONSENT_VERSION, analytics, marketing, updatedAt: new Date().toISOString() }),
    );
  } catch {
    unsavedConsent = { analytics, marketing };
  }

  window.dispatchEvent(new Event(CONSENT_CHANGED_EVENT));
};
