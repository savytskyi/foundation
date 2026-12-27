import { useMemo, useSyncExternalStore } from 'react';
import type { Consent, User } from '../api/types';
import { hasOptionalAnalytics } from '../config/env';

/**
 * The privacy choice made in this browser. No choice means no consent.
 *
 * `owner` is the account it belongs to, or null while nobody has signed in since it was made.
 * `synced` is false until the account knows about it.
 */
type DeviceChoice = Consent & { owner: string | null; synced: boolean };

export const CONSENT_STORAGE_KEY = 'template-react-app.consent';
/** Raise this when the purposes or providers change, so that everybody is asked again. */
const CONSENT_VERSION = 1;

/** Used when the browser blocks storage: the choice then lasts until the page is left. */
let unsaved: string | null = null;
let isPanelOpen = false;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(CONSENT_STORAGE_KEY) ?? unsaved;
  } catch {
    return unsaved;
  }
}

function parseChoice(raw: string | null): DeviceChoice | null {
  try {
    const value = JSON.parse(raw ?? 'null') as (DeviceChoice & { version: number }) | null;

    if (
      hasOptionalAnalytics() &&
      value?.version === CONSENT_VERSION &&
      typeof value.analytics === 'boolean' &&
      typeof value.marketing === 'boolean'
    ) {
      const { analytics, marketing, owner, synced } = value;
      return { analytics, marketing, owner, synced };
    }
  } catch {
    // Damaged. Asking again is the safe answer.
  }

  return null;
}

const readChoice = () => parseChoice(readRaw());

function writeChoice(choice: DeviceChoice | null) {
  const raw = choice && JSON.stringify({ version: CONSENT_VERSION, ...choice });
  unsaved = raw;

  try {
    // Removed first: when storage is full, the old choice must not survive the new one.
    window.localStorage.removeItem(CONSENT_STORAGE_KEY);
    if (raw) {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, raw);
      unsaved = null;
    }
  } catch {
    // Kept in memory.
  }

  notify();
}

/** Read again before every use, so that a withdrawal in another tab counts at once. */
export const allows = (purpose: keyof Consent) => readChoice()?.[purpose] === true;

export function onConsentChange(listener: () => void) {
  function handleStorage(event: StorageEvent) {
    if (event.key === CONSENT_STORAGE_KEY || event.key === null) {
      listener();
    }
  }

  listeners.add(listener);
  window.addEventListener('storage', handleStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', handleStorage);
  };
}

/** What somebody chose just now. */
export function chooseConsent({ analytics, marketing }: Consent, userId: string | null) {
  writeChoice({ analytics, marketing, owner: userId, synced: false });
}

/** For a new account: the choice made before signing up, unless it was made by a user who left. */
export function getVisitorConsent(): Consent | undefined {
  const choice = readChoice();
  return choice && choice.owner === null
    ? { analytics: choice.analytics, marketing: choice.marketing }
    : undefined;
}

/**
 * Brings the choice of this browser and of the account together when a session starts.
 * Returns what the account has to be told, or null.
 */
export function reconcileConsent(user: Pick<User, 'id' | 'consent'>): Consent | null {
  if (!hasOptionalAnalytics()) {
    return null;
  }

  const choice = readChoice();
  const account = user.consent ?? null;

  // Somebody else's choice says nothing about this user.
  if (!choice || (choice.owner !== null && choice.owner !== user.id)) {
    if (choice || account) {
      writeChoice(account && { ...account, owner: user.id, synced: true });
    }
    return null;
  }

  const consent = {
    analytics: choice.analytics && account?.analytics !== false,
    marketing: choice.marketing && account?.marketing !== false,
  };
  // A choice the account knows only narrows this browser. Sending it back would undo what the
  // user has allowed on another device since.
  const mustTell =
    !account ||
    (!choice.synced && (account.analytics !== consent.analytics || account.marketing !== consent.marketing));

  writeChoice({ ...consent, owner: user.id, synced: !mustTell });
  return mustTell ? consent : null;
}

/** The account has stored this choice. */
export function confirmConsent(userId: string, consent: Consent) {
  const choice = readChoice();

  if (choice?.owner === userId && choice.analytics === consent.analytics && choice.marketing === consent.marketing) {
    writeChoice({ ...choice, synced: true });
  }
}

export function setPrivacyPanelOpen(open: boolean) {
  isPanelOpen = open;
  notify();
}

export function useConsent() {
  const raw = useSyncExternalStore(onConsentChange, readRaw);
  const isOpen = useSyncExternalStore(onConsentChange, () => isPanelOpen);
  const choice = useMemo(() => parseChoice(raw), [raw]);

  return { choice, isOpen, isAvailable: hasOptionalAnalytics() };
}
