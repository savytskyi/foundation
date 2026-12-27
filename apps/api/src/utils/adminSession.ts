import { CookieOptions, Request, Response } from 'express';
import type { JWTPayload } from '../types';

export const ADMIN_REFRESH_COOKIE = 'admin_refresh_token';
const ADMIN_COOKIE_PATH = '/api/admin/auth';

export function refreshCookieOptions(path: string): CookieOptions {
  const isProduction = process.env.NODE_ENV === 'production';

  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'strict' : 'lax',
    path,
    maxAge: 14 * 24 * 60 * 60 * 1000,
  };
}

export function setAdminRefreshCookie(res: Response, token: string): void {
  res.cookie(ADMIN_REFRESH_COOKIE, token, refreshCookieOptions(ADMIN_COOKIE_PATH));
}

export function clearAdminRefreshCookie(res: Response): void {
  res.clearCookie(ADMIN_REFRESH_COOKIE, refreshCookieOptions(ADMIN_COOKIE_PATH));
}

export function getCookieValue(req: Request, name: string): string | null {
  const cookieHeader = req.headers.cookie;

  if (!cookieHeader) {
    return null;
  }

  const cookies = cookieHeader.split(';');

  for (const cookie of cookies) {
    const [rawName, ...rawValueParts] = cookie.trim().split('=');

    if (rawName !== name) {
      continue;
    }

    const rawValue = rawValueParts.join('=');
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return null;
    }
  }

  return null;
}
/** An enabled age limit requires a timestamp from the original MFA sign-in. */
export function isAdminSessionExpired(token: JWTPayload): boolean {
  const setting = process.env.ADMIN_SESSION_MAX_AGE_SECONDS?.trim();
  if (!setting || token.adminMfa !== true) return false;
  const maxAge = Number(setting);
  const started = token.adminAuthenticatedAt;
  const now = Math.floor(Date.now() / 1000);
  return !Number.isSafeInteger(maxAge) || maxAge <= 0 || started === undefined
    || !Number.isSafeInteger(started) || started > now || now - started >= maxAge;
}
