import { createContext, useCallback, useContext, useMemo, type PropsWithChildren } from 'react';
import { getAttribution } from '../analytics/attribution';
import { getVisitorConsent } from '../analytics/consent';
import {
  confirmPasswordReset,
  exchangeAppleToken,
  exchangeGoogleToken,
  loginWithPassword,
  registerWithPassword,
  requestPasswordReset,
  requestPhoneCode,
  verifyPhoneCode,
  type VisitorDetails,
} from '../api/auth';
import type { JsonRequest } from '../api/http';
import type { Consent, User } from '../api/types';
import { useSession } from './useSession';

type AuthContextValue = {
  user: User | null;
  isAuthenticated: boolean;
  isBootstrapping: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  confirmPasswordReset: (uid: string, token: string, newPassword: string) => Promise<void>;
  requestPhoneCode: (phoneNumber: string, turnstileToken: string) => Promise<void>;
  verifyPhoneCode: (phoneNumber: string, verificationCode: string) => Promise<void>;
  loginWithGoogle: (authToken: string) => Promise<void>;
  loginWithApple: (authToken: string, nonce: string, name?: string) => Promise<void>;
  logout: () => Promise<void>;
  /** Logs out; the login page shows the notice. */
  endSession: (notice?: string) => Promise<void>;
  /** Set after leaving on purpose, null when the session ended by itself. */
  signOut: { notice?: string } | null;
  apiFetch: JsonRequest;
  refreshProfile: () => Promise<User | null>;
  updateLocalUser: (user: User) => void;
  /** Stores a privacy choice for this browser and, when signed in, for the account. */
  saveConsent: (consent: Consent) => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

/** A choice that a user of this browser left behind is not the choice of whoever signs in now. */
function getVisitor(): VisitorDetails | undefined {
  const consent = getVisitorConsent();
  return consent && { consent, attribution: getAttribution() };
}

/** The ways to sign in, on top of the session itself. */
export function AuthProvider({ children }: PropsWithChildren) {
  const {
    user,
    isAuthenticated,
    isBootstrapping,
    signOut,
    requestJson,
    apiFetch,
    startSession,
    clearSession,
    endSession,
    logout,
    refreshProfile,
    updateLocalUser,
    saveConsent,
  } = useSession();

  const login = useCallback(
    async (email: string, password: string) => {
      await startSession(
        await loginWithPassword(requestJson, email, password, getVisitor()?.attribution),
        'email',
      );
    },
    [startSession, requestJson],
  );

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      await startSession(
        await registerWithPassword(requestJson, name, email, password, getVisitor()),
      );
    },
    [startSession, requestJson],
  );

  const requestPhoneCodeForUser = useCallback(
    async (phoneNumber: string, turnstileToken: string) => {
      await requestPhoneCode(requestJson, phoneNumber, turnstileToken);
    },
    [requestJson],
  );

  const requestPasswordResetForUser = useCallback(
    async (email: string) => {
      await requestPasswordReset(requestJson, email);
    },
    [requestJson],
  );

  const confirmPasswordResetForUser = useCallback(
    async (uid: string, token: string, newPassword: string) => {
      await confirmPasswordReset(requestJson, uid, token, newPassword);
      clearSession();
    },
    [clearSession, requestJson],
  );

  const verifyPhoneCodeForUser = useCallback(
    async (phoneNumber: string, verificationCode: string) => {
      await startSession(
        await verifyPhoneCode(requestJson, phoneNumber, verificationCode, getVisitor()),
        'phone',
      );
    },
    [startSession, requestJson],
  );

  const loginWithGoogleForUser = useCallback(
    async (authToken: string) => {
      await startSession(
        await exchangeGoogleToken(requestJson, authToken, getVisitor()),
        'google',
      );
    },
    [startSession, requestJson],
  );

  const loginWithAppleForUser = useCallback(
    async (authToken: string, nonce: string, name?: string) => {
      await startSession(
        await exchangeAppleToken(requestJson, authToken, nonce, name, getVisitor()),
        'apple',
      );
    },
    [startSession, requestJson],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated,
      isBootstrapping,
      login,
      register,
      requestPasswordReset: requestPasswordResetForUser,
      confirmPasswordReset: confirmPasswordResetForUser,
      requestPhoneCode: requestPhoneCodeForUser,
      verifyPhoneCode: verifyPhoneCodeForUser,
      loginWithGoogle: loginWithGoogleForUser,
      loginWithApple: loginWithAppleForUser,
      logout,
      endSession,
      signOut,
      apiFetch,
      refreshProfile,
      updateLocalUser,
      saveConsent,
    }),
    [
      apiFetch,
      endSession,
      signOut,
      isBootstrapping,
      login,
      confirmPasswordResetForUser,
      loginWithAppleForUser,
      loginWithGoogleForUser,
      logout,
      refreshProfile,
      register,
      requestPasswordResetForUser,
      requestPhoneCodeForUser,
      isAuthenticated,
      user,
      updateLocalUser,
      saveConsent,
      verifyPhoneCodeForUser,
    ],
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
