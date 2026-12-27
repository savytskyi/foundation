import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { ApiError, getErrorMessage, requestJson } from '../api/http';
import type { AdminMfaSetupResponse, AdminSessionUser, SessionResponse } from '../api/types';
import { clearSentryTrail } from '../sentry';

type AuthContextValue = {
  user: AdminSessionUser | null;
  isBootstrapping: boolean;
  isAuthenticated: boolean;
  /** Why the admin is on the sign-in page, when they did not choose to be. */
  sessionNotice: string | null;
  login: (email: string, password: string, mfaCode?: string) => Promise<void>;
  startMfaSetup: (password: string) => Promise<AdminMfaSetupResponse>;
  verifyMfaSetup: (mfaCode: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  apiFetch: <T>(path: string, init?: RequestInit) => Promise<T>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

// Set while a sign-out has not been confirmed by the server. The refresh cookie is
// httpOnly, so without this a reload would silently sign the admin back in.
const LOGOUT_PENDING_KEY = 'admin.logoutPending';

const SESSION_ENDED = 'Your session has ended. Please sign in again.';
const MFA_SESSION_REQUIRED = 'This session did not pass the authenticator check. Sign in again with your code.';
const ADMIN_ACCESS_REQUIRED = 'This account no longer has admin access.';
const ACCOUNT_CHANGED = 'Another admin signed in with this browser. Reload the page to continue as that admin.';
const UNEXPECTED_ANSWER = 'The server sent an unexpected answer. Check that the panel points to the right API address.';
const LOGOUT_UNCONFIRMED =
  'The server did not confirm the sign-out, so the session may still be active. Reload this page to try again.';

function withJsonHeaders(init: RequestInit = {}, token?: string): RequestInit {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return {
    ...init,
    headers,
    credentials: 'include',
  };
}

/** A wrong API address often answers with a web page and status 200. That is not a session. */
function readSession(payload: unknown): SessionResponse {
  const { accessToken, user } = (payload ?? {}) as Partial<SessionResponse>;

  if (typeof accessToken !== 'string' || !user?.id) {
    throw new Error(UNEXPECTED_ANSWER);
  }

  return { accessToken, user };
}

function hasApiStatus(error: unknown, status: number): error is ApiError {
  return error instanceof ApiError && error.status === status;
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<SessionResponse | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  // The current session for code that runs outside rendering. It keeps apiFetch stable,
  // so a token refresh does not make pages reload and drop unsaved edits.
  const sessionRef = useRef<SessionResponse | null>(null);
  const refreshPromiseRef = useRef<Promise<string | null> | null>(null);

  const applySession = useCallback((nextSession: SessionResponse | null, notice: string | null = null) => {
    sessionRef.current = nextSession;
    if (!nextSession) {
      clearSentryTrail();
    }
    setSession(nextSession);
    setSessionNotice(notice);
  }, []);

  const refreshSession = useCallback((): Promise<string | null> => {
    if (refreshPromiseRef.current) {
      return refreshPromiseRef.current;
    }

    const previousSession = sessionRef.current;
    // Signing in or out while the refresh is running makes its answer outdated.
    const isOutdated = () => sessionRef.current !== previousSession;

    const refresh = (async () => {
      try {
        const payload = readSession(
          await requestJson('/api/admin/auth/refresh', withJsonHeaders({ method: 'POST' })),
        );

        if (isOutdated()) {
          return null;
        }

        // Tabs share the refresh cookie. Continuing would send this admin's pending
        // request, and record it in the audit log, as somebody else.
        if (previousSession && previousSession.user.id !== payload.user.id) {
          applySession(null, ACCOUNT_CHANGED);
          return null;
        }

        applySession(payload);
        return payload.accessToken;
      } catch (error) {
        if (!hasApiStatus(error, 401)) {
          throw error;
        }

        if (!isOutdated()) {
          applySession(null, previousSession ? SESSION_ENDED : null);
        }

        return null;
      } finally {
        refreshPromiseRef.current = null;
      }
    })();

    refreshPromiseRef.current = refresh;
    return refresh;
  }, [applySession]);

  const requestLogout = useCallback(async (accessToken?: string) => {
    localStorage.setItem(LOGOUT_PENDING_KEY, 'true');

    try {
      // The refresh cookie identifies the session, so this also works after the
      // access token has expired.
      await requestJson('/api/admin/auth/logout', withJsonHeaders({ method: 'POST' }, accessToken));
      localStorage.removeItem(LOGOUT_PENDING_KEY);
    } catch {
      setSessionNotice(LOGOUT_UNCONFIRMED);
    }
  }, []);

  useEffect(() => {
    const restore = async () => {
      if (localStorage.getItem(LOGOUT_PENDING_KEY)) {
        await requestLogout();
        return;
      }

      try {
        await refreshSession();
      } catch (error) {
        setSessionNotice(getErrorMessage(error, SESSION_ENDED));
      }
    };

    void restore().finally(() => setIsBootstrapping(false));
  }, [refreshSession, requestLogout]);

  const login = useCallback(
    async (email: string, password: string, mfaCode?: string) => {
      const payload = readSession(
        await requestJson(
          '/api/admin/auth/login',
          withJsonHeaders({
            method: 'POST',
            body: JSON.stringify({ email, password, ...(mfaCode ? { mfaCode } : {}) }),
          }),
        ),
      );

      localStorage.removeItem(LOGOUT_PENDING_KEY);
      applySession(payload);
    },
    [applySession],
  );

  const logout = useCallback(async () => {
    const accessToken = sessionRef.current?.accessToken;
    applySession(null);
    await requestLogout(accessToken);
  }, [applySession, requestLogout]);

  const apiFetch = useCallback(
    async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
      const execute = (token?: string) => requestJson<T>(path, withJsonHeaders(init, token));
      const started = sessionRef.current;
      const token = started?.accessToken;
      // Another admin may have signed in since. This request and its answer are not theirs.
      const isSomebodyElse = () => Boolean(sessionRef.current && sessionRef.current.user.id !== started?.user.id);

      try {
        try {
          return await execute(token);
        } catch (error) {
          if (!hasApiStatus(error, 401) || isSomebodyElse()) {
            throw error;
          }

          const currentToken = sessionRef.current?.accessToken;
          const nextToken = currentToken !== token ? currentToken : await refreshSession();

          if (!nextToken) {
            throw error;
          }

          return await execute(nextToken);
        }
      } catch (error) {
        const currentSession = sessionRef.current;

        // Other 403 answers refuse one action. These concern the whole session.
        if (currentSession && !isSomebodyElse() && hasApiStatus(error, 403)) {
          if (error.code === 'ADMIN_MFA_SESSION_REQUIRED') {
            applySession(null, MFA_SESSION_REQUIRED);
          } else if (error.code === 'ADMIN_ACCESS_REQUIRED') {
            applySession(null, ADMIN_ACCESS_REQUIRED);
          } else if (error.code === 'ADMIN_MFA_ENROLLMENT_REQUIRED') {
            applySession({ ...currentSession, user: { ...currentSession.user, adminMfaEnabled: false } });
          }
        }

        throw error;
      }
    },
    [applySession, refreshSession],
  );

  const startMfaSetup = useCallback(
    async (password: string) => apiFetch<AdminMfaSetupResponse>('/api/admin/auth/mfa/setup', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
    [apiFetch],
  );

  const verifyMfaSetup = useCallback(
    async (mfaCode: string, password: string) => {
      const payload = readSession(
        await apiFetch('/api/admin/auth/mfa/verify', {
          method: 'POST',
          body: JSON.stringify({ mfaCode, password }),
        }),
      );

      // The old token was issued before MFA and the backend refuses it from now on.
      applySession(payload);
    },
    [apiFetch, applySession],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      isBootstrapping,
      isAuthenticated: session !== null,
      sessionNotice,
      login,
      startMfaSetup,
      verifyMfaSetup,
      logout,
      apiFetch,
    }),
    [apiFetch, isBootstrapping, login, logout, session, sessionNotice, startMfaSetup, verifyMfaSetup],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }

  return context;
}
