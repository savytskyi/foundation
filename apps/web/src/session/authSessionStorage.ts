import type { User } from '../api/types';

export type SessionState = {
  /** New with every sign-in. Not a secret: it only tells one session of this browser from another. */
  id: string;
  user: User;
  /** In memory only, and empty until the first refresh after a page load. */
  accessToken: string;
  /** From a version that kept tokens in localStorage. The first refresh exchanges it for the cookie. */
  legacyRefreshToken?: string;
};

export const SESSION_STORAGE_KEY = 'template-react-app.session';
export const SIGN_OUT_STORAGE_KEY = 'template-react-app.sign-out';

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Storage is full or blocked: the session still works until the page is closed.
  }
}

/** Who is signed in, for the next page load and the other tabs. The session itself is an HttpOnly cookie. */
export function loadStoredSession(): SessionState | null {
  try {
    const stored = JSON.parse(read(SESSION_STORAGE_KEY) ?? 'null') as {
      id?: string;
      user?: User;
      refreshToken?: string;
    } | null;

    if (!stored?.user?.id || !(stored.id || stored.refreshToken)) {
      return null;
    }

    return {
      id: stored.id ?? 'legacy',
      user: stored.user,
      accessToken: '',
      ...(stored.refreshToken ? { legacyRefreshToken: stored.refreshToken } : {}),
    };
  } catch {
    return null;
  }
}

export function saveStoredSession({ id, user }: SessionState) {
  write(SESSION_STORAGE_KEY, JSON.stringify({ id, user }));
}

export function clearStoredSession() {
  write(SESSION_STORAGE_KEY, null);
}

/** The user whose logout the server has not confirmed. Until then their cookie is still good. */
export function loadPendingSignOut(): string | null {
  return read(SIGN_OUT_STORAGE_KEY);
}

export function savePendingSignOut(userId: string | null) {
  write(SIGN_OUT_STORAGE_KEY, userId);
}
