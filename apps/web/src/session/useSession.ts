import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { forgetAttribution, getAttribution } from '../analytics/attribution';
import { identifyUser, mustReload, resetAnalytics, startAnalytics, trackLoginSuccess } from '../analytics/client';
import { chooseConsent, confirmConsent, reconcileConsent } from '../analytics/consent';
import { fetchCurrentUser, logoutSession, refreshAccessToken } from '../api/auth';
import { ApiError, createJsonRequest, withJsonHeaders, type JsonRequest } from '../api/http';
import type { Consent, SessionResponse, User } from '../api/types';
import { syncUserAttribution, updateConsent } from '../api/user';
import { expectUser } from '../api/validate';
import { appEnv } from '../config/env';
import { randomId } from '../utils/randomId';
import {
  clearStoredSession,
  loadPendingSignOut,
  loadStoredSession,
  savePendingSignOut,
  saveStoredSession,
  SESSION_STORAGE_KEY,
  type SessionState,
} from './authSessionStorage';

// Only a 401 means the session is gone. A 403 means "not allowed to do this" and
// network errors, 429 or 5xx say nothing about the session, so they all keep it.
function hasApiStatus(error: unknown, ...statuses: number[]): error is ApiError {
  return error instanceof ApiError && statuses.includes(error.status);
}

/**
 * The life of a session: restoring, refreshing, following other tabs, and ending it.
 * How somebody signs in is not known here; see AuthProvider.
 */
export function useSession() {
  const [session, setSession] = useState<SessionState | null>(loadStoredSession);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [signOut, setSignOut] = useState<{ notice?: string } | null>(null);
  // The current session, readable by requests that started before the last render.
  const sessionRef = useRef<SessionState | null>(session);
  const refreshRef = useRef<{ sessionId: string; promise: Promise<string | null> } | null>(null);

  const signOutRef = useRef<Promise<void> | null>(null);

  const requestJson = useMemo(() => createJsonRequest(appEnv.apiBaseUrl), []);

  /** For signing in. The late answer to a logout would remove the cookie of the new session. */
  const requestAfterSignOut = useCallback<JsonRequest>(
    async (path, init) => {
      await signOutRef.current;
      return requestJson(path, init);
    },
    [requestJson],
  );

  const getSession = useCallback(() => sessionRef.current ?? loadStoredSession(), []);

  // A slow response must never bring back a session that was ended or replaced meanwhile.
  const isCurrent = useCallback(
    (started: SessionState) => getSession()?.id === started.id,
    [getSession],
  );

  const storeSession = useCallback((nextSession: SessionState) => {
    saveStoredSession(nextSession);
    sessionRef.current = nextSession;
    setSession(nextSession);
  }, []);

  /** Takes over what is stored: another tab signed in or out, or changed the profile. */
  const followStoredSession = useCallback(() => {
    const previous = sessionRef.current;
    const stored = loadStoredSession();
    const next = stored && stored.id === previous?.id ? { ...stored, accessToken: previous.accessToken } : stored;
    sessionRef.current = next;
    setSession(next);

    if (next?.user.id !== previous?.user.id) {
      resetAnalytics();
      if (next) {
        identifyUser(next.user.id);
      }
    }
  }, []);

  const clearSession = useCallback(() => {
    clearStoredSession();
    sessionRef.current = null;
    setSession(null);
    resetAnalytics();
    forgetAttribution();
  }, []);

  /** The server refused this session. The one that another tab has started meanwhile stays. */
  const dropSession = useCallback(
    (refused: SessionState) => {
      const stored = loadStoredSession();
      if (stored && stored.id !== refused.id) {
        followStoredSession();
      } else {
        clearSession();
      }
    },
    [clearSession, followStoredSession],
  );

  /** Without an answer the cookie is still good, so this is repeated when there is a connection again. */
  const tellServerAboutSignOut = useCallback(
    (session: Parameters<typeof logoutSession>[1]) => {
      savePendingSignOut(session.userId);
      signOutRef.current = logoutSession(requestJson, session).then(
        () => savePendingSignOut(null),
        () => undefined,
      );
      return signOutRef.current;
    },
    [requestJson],
  );

  // Signing out always works on this device. Telling the server also ends the other sessions.
  const endSession = useCallback(
    async (notice?: string) => {
      const ended = getSession();
      setSignOut({ notice });
      clearSession();

      if (ended) {
        const { user, accessToken, legacyRefreshToken } = ended;
        await tellServerAboutSignOut({ userId: user.id, accessToken, legacyRefreshToken });
      }
    },
    [clearSession, getSession, tellServerAboutSignOut],
  );

  useEffect(() => {
    function finishSignOut() {
      const userId = loadPendingSignOut();
      if (userId) {
        void tellServerAboutSignOut({ userId });
      }
    }

    finishSignOut();
    window.addEventListener('online', finishSignOut);
    return () => window.removeEventListener('online', finishSignOut);
  }, [tellServerAboutSignOut]);

  const updateLocalUser = useCallback(
    (user: User) => {
      const currentSession = sessionRef.current;
      if (currentSession) {
        storeSession({ ...currentSession, user });
      }
    },
    [storeSession],
  );

  useEffect(() => {
    function handleStorage(event: StorageEvent) {
      if (event.key === null || event.key === SESSION_STORAGE_KEY) {
        followStoredSession();
      }
    }

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [followStoredSession]);

  /** Settles the privacy choice for this user first, so that nothing is sent that it does not cover. */
  const followUser = useCallback(
    async (user: User, accessToken: string) => {
      const consent = reconcileConsent(user);
      startAnalytics();
      identifyUser(user.id);

      try {
        if (consent) {
          await updateConsent(requestJson, consent, accessToken);
          confirmConsent(user.id, consent);
        }

        const attribution = getAttribution();
        if (attribution && getSession()?.user.id === user.id) {
          await syncUserAttribution(requestJson, attribution, accessToken);
        }
      } catch {
        // Must not get in the way of signing in or paying. The next session start tries again.
      }
    },
    [getSession, requestJson],
  );

  const startSession = useCallback(
    async (payload: SessionResponse, loginMethod?: string) => {
      const previousUserId = getSession()?.user.id;
      if (previousUserId && previousUserId !== payload.user.id) {
        clearSession();
      }

      savePendingSignOut(null); // This sign-in replaced the cookie.
      storeSession({ id: randomId(), user: payload.user, accessToken: payload.access });
      setSignOut(null);
      void followUser(payload.user, payload.access);

      if (loginMethod && !payload.isNewUser) {
        trackLoginSuccess(loginMethod);
      }
    },
    [clearSession, followUser, getSession, storeSession],
  );

  /** Returns a fresh access token, or null when the session is over or was replaced. */
  const refreshSession = useCallback(
    async (loadUser: boolean): Promise<string | null> => {
      const started = getSession();
      if (!started) {
        return null;
      }

      if (refreshRef.current?.sessionId === started.id) {
        return refreshRef.current.promise;
      }

      // The user signed in again meanwhile: use that session if it is the same account's.
      const getReplacementToken = () => {
        const replacement = getSession();
        return replacement?.user.id === started.user.id ? replacement.accessToken : null;
      };

      const promise = (async () => {
        let accessToken: string;

        try {
          const { access } = await refreshAccessToken(requestJson, started.user.id, started.legacyRefreshToken);
          accessToken = access;
        } catch (error) {
          if (hasApiStatus(error, 400, 401)) {
            if (!isCurrent(started)) {
              return getReplacementToken();
            }
            dropSession(started);
            return null;
          }
          throw error;
        }

        const current = getSession();
        if (current?.id !== started.id) {
          return getReplacementToken();
        }

        // The profile may have been edited meanwhile.
        const refreshed: SessionState = { id: started.id, user: current.user, accessToken };
        storeSession(refreshed);

        if (loadUser) {
          try {
            const user = await fetchCurrentUser(requestJson, refreshed.accessToken);
            if (!isCurrent(refreshed)) {
              return getReplacementToken();
            }
            storeSession({ ...refreshed, user });
            void followUser(user, refreshed.accessToken);
          } catch (error) {
            if (hasApiStatus(error, 401) && isCurrent(refreshed)) {
              dropSession(refreshed);
              return null;
            }
            throw error; // Also when the session was replaced: this answer is not about the new one.
          }
        }

        return refreshed.accessToken;
      })();

      const entry = { sessionId: started.id, promise };
      refreshRef.current = entry;

      try {
        return await promise;
      } finally {
        if (refreshRef.current === entry) {
          refreshRef.current = null;
        }
      }
    },
    [dropSession, followUser, getSession, isCurrent, requestJson, storeSession],
  );

  useEffect(() => {
    let isActive = true;

    async function bootstrapSession() {
      try {
        if (loadStoredSession()) {
          await refreshSession(true);
        }
      } catch {
        // The API is restarting or out of reach. The user stays signed in, and the next request tries again.
      } finally {
        if (isActive) {
          startAnalytics();
          setIsBootstrapping(false);
        }
      }
    }

    void bootstrapSession();

    return () => {
      isActive = false;
    };
  }, [refreshSession]);

  const apiFetch = useCallback(
    async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
      const started = getSession();
      if (!started) {
        throw new ApiError('Authentication required', 401, null);
      }

      const execute = (token: string) =>
        requestJson<T>(path, withJsonHeaders(init, token));

      const token = started.accessToken || (await refreshSession(false));
      if (!token) {
        throw new ApiError('Authentication required', 401, null);
      }

      try {
        return await execute(token);
      } catch (error) {
        const current = getSession();
        // Never repeat one account's request with the tokens of another.
        if (!hasApiStatus(error, 401) || (current && current.user.id !== started.user.id)) {
          throw error;
        }

        // Another request may have refreshed the token while this one was on its way.
        const nextToken =
          current?.accessToken && current.accessToken !== token
            ? current.accessToken
            : await refreshSession(false); // Clears the session when it is over.

        if (nextToken) {
          return execute(nextToken);
        }

        throw error;
      }
    },
    [getSession, refreshSession, requestJson],
  );

  const refreshProfile = useCallback(async () => {
    const userId = getSession()?.user.id;

    try {
      const nextUser = expectUser(await apiFetch<User>('/api/users/me'));
      if (getSession()?.user.id !== userId) {
        return null;
      }
      updateLocalUser(nextUser);
      return nextUser;
    } catch {
      return null;
    }
  }, [apiFetch, getSession, updateLocalUser]);

  /**
   * Counts on this device at once. Throws when the account could not be told; the next session start
   * tries again.
   */
  const saveConsent = useCallback(
    async (consent: Consent) => {
      const current = getSession();
      chooseConsent(consent, current?.user.id ?? null);

      if (current) {
        await apiFetch('/api/users/consent', { method: 'PUT', body: JSON.stringify(consent) });
        confirmConsent(current.user.id, consent);

        if (getSession()?.user.id === current.user.id) {
          identifyUser(current.user.id);
          const attribution = getAttribution();
          if (attribution) {
            await syncUserAttribution(apiFetch, attribution).catch(() => undefined);
          }
        }
      }

      if (mustReload()) {
        window.location.reload();
      }
    },
    [apiFetch, getSession],
  );

  const logout = useCallback(() => endSession(), [endSession]);

  return {
    user: session?.user ?? null,
    isAuthenticated: Boolean(session),
    isBootstrapping,
    signOut,
    requestJson: requestAfterSignOut,
    apiFetch,
    startSession,
    clearSession,
    endSession,
    logout,
    refreshProfile,
    updateLocalUser,
    saveConsent,
  };
}
