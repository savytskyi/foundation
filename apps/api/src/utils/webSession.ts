import type { Request, Response } from 'express';
import { getCookieValue, refreshCookieOptions } from './adminSession';

export const WEB_REFRESH_COOKIE = 'web_refresh_token';
/** Asks for the refresh token in a cookie. Other websites cannot send it, so it also stops forged requests. */
export const SESSION_TRANSPORT_HEADER = 'X-Session-Transport';

const cookieOptions = () => refreshCookieOptions('/api/auth');

export function usesSessionCookie(req: Request): boolean {
  return req.get(SESSION_TRANSPORT_HEADER) === 'cookie';
}

export function getWebRefreshToken(req: Request): string | null {
  return usesSessionCookie(req) ? getCookieValue(req, WEB_REFRESH_COOKIE) : null;
}

/** What of new tokens goes into the answer. A browser gets the refresh token where scripts cannot read it. */
export function deliverTokens(
  req: Request,
  res: Response,
  tokens: { access: string; refresh: string },
): { access: string; refresh?: string } {
  if (!usesSessionCookie(req)) {
    return tokens;
  }

  res.cookie(WEB_REFRESH_COOKIE, tokens.refresh, cookieOptions());
  return { access: tokens.access };
}

export function clearWebRefreshCookie(res: Response): void {
  res.clearCookie(WEB_REFRESH_COOKIE, cookieOptions());
}
