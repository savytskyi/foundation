import type { JsonRequest } from './http';
import { withJsonHeaders, withSessionCookie } from './http';
import type { Consent, RefreshResponse, SessionResponse, User } from './types';
import { expectSession, expectToken, expectUser } from './validate';

const SESSION_TIMEOUT_MS = 15_000;

/** What the browser may tell the API about a visitor. Undefined fields are not sent. */
export type VisitorDetails = { attribution?: Record<string, string>; consent?: Consent };

export async function fetchCurrentUser(request: JsonRequest, accessToken: string) {
  // The app waits for this before it shows anything, so it must not wait for a server that hangs.
  const init = { signal: AbortSignal.timeout(SESSION_TIMEOUT_MS) };
  return expectUser(await request<User>('/api/users/me', withJsonHeaders(init, accessToken)));
}

export async function loginWithPassword(
  request: JsonRequest,
  email: string,
  password: string,
  attribution?: VisitorDetails['attribution'],
) {
  return expectSession(
    await request<SessionResponse>(
      '/api/auth/login',
      withSessionCookie({
        method: 'POST',
        body: JSON.stringify({ email, password, attribution }),
      }),
    ),
  );
}

export async function registerWithPassword(
  request: JsonRequest,
  name: string,
  email: string,
  password: string,
  visitor?: VisitorDetails,
) {
  return expectSession(
    await request<SessionResponse>(
      '/api/auth/register',
      withSessionCookie({
        method: 'POST',
        body: JSON.stringify({ name, email, password, ...visitor }),
      }),
    ),
  );
}

export function requestPhoneCode(
  request: JsonRequest,
  phoneNumber: string,
  turnstileToken: string,
) {
  return request<{ message: string; expiresAt: string }>(
    '/api/auth/phone/request',
    withJsonHeaders({
      method: 'POST',
      body: JSON.stringify({ phoneNumber, turnstileToken }),
    }),
  );
}

export async function verifyPhoneCode(
  request: JsonRequest,
  phoneNumber: string,
  verificationCode: string,
  visitor?: VisitorDetails,
) {
  return expectSession(
    await request<SessionResponse>(
      '/api/auth/phone/verify',
      withSessionCookie({
        method: 'POST',
        body: JSON.stringify({ phoneNumber, verificationCode, ...visitor }),
      }),
    ),
  );
}

export function requestPasswordReset(request: JsonRequest, email: string) {
  return request<{ message: string }>(
    '/api/auth/password-reset',
    withJsonHeaders({
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  );
}

export function confirmPasswordReset(
  request: JsonRequest,
  uid: string,
  token: string,
  newPassword: string,
) {
  return request<{ message: string }>(
    `/api/auth/password-reset/confirm/${encodeURIComponent(uid)}/${encodeURIComponent(token)}`,
    withJsonHeaders({
      method: 'POST',
      body: JSON.stringify({ password: newPassword }),
    }),
  );
}

export async function exchangeGoogleToken(
  request: JsonRequest,
  authToken: string,
  visitor?: VisitorDetails,
) {
  return expectSession(
    await request<SessionResponse>(
      '/api/auth/google',
      withSessionCookie({
        method: 'POST',
        body: JSON.stringify({ authToken, ...visitor }),
      }),
    ),
  );
}

export async function exchangeAppleToken(
  request: JsonRequest,
  authToken: string,
  nonce: string,
  name?: string,
  visitor?: VisitorDetails,
) {
  return expectSession(
    await request<SessionResponse>(
      '/api/auth/apple',
      withSessionCookie({
        method: 'POST',
        body: JSON.stringify({ authToken, nonce, name: name || undefined, ...visitor }),
      }),
    ),
  );
}

/** All tabs share the cookie, so the API is told whose session is meant and refuses anybody else's. */
export async function refreshAccessToken(request: JsonRequest, userId: string, legacyRefreshToken?: string) {
  return expectToken(
    await request<RefreshResponse>(
      '/api/auth/refresh',
      withSessionCookie({
        method: 'POST',
        body: JSON.stringify({ userId, refreshToken: legacyRefreshToken }),
        signal: AbortSignal.timeout(SESSION_TIMEOUT_MS),
      }),
    ),
  );
}

/** Works with the cookie alone, because the access token may have expired. */
export function logoutSession(
  request: JsonRequest,
  { userId, accessToken, legacyRefreshToken }: { userId: string; accessToken?: string; legacyRefreshToken?: string },
) {
  return request<null>(
    '/api/auth/logout',
    withSessionCookie(
      {
        method: 'POST',
        body: JSON.stringify({ userId, refreshToken: legacyRefreshToken }),
        signal: AbortSignal.timeout(SESSION_TIMEOUT_MS),
      },
      accessToken,
    ),
  );
}

export function resendVerificationEmail(request: JsonRequest) {
  return request<{ message: string; email: string }>('/api/auth/resend-verification', {
    method: 'POST',
  });
}
