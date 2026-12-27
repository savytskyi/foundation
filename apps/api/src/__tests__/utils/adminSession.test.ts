import { Request, Response } from 'express';
import {
  ADMIN_REFRESH_COOKIE,
  clearAdminRefreshCookie,
  getCookieValue,
  setAdminRefreshCookie,
} from '../../utils/adminSession';

const COOKIE_OPTIONS = {
  httpOnly: true,
  path: '/api/admin/auth',
  maxAge: 14 * 24 * 60 * 60 * 1000,
};

describe('adminSession', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('sets a lax non-secure refresh cookie outside production', () => {
    process.env.NODE_ENV = 'development';
    const res = {
      cookie: jest.fn(),
    } as unknown as Response;

    setAdminRefreshCookie(res, 'refresh-token');

    expect(res.cookie).toHaveBeenCalledWith(ADMIN_REFRESH_COOKIE, 'refresh-token', {
      ...COOKIE_OPTIONS,
      secure: false,
      sameSite: 'lax',
    });
  });

  it('sets a strict secure refresh cookie in production', () => {
    process.env.NODE_ENV = 'production';
    const res = {
      cookie: jest.fn(),
    } as unknown as Response;

    setAdminRefreshCookie(res, 'refresh-token');

    expect(res.cookie).toHaveBeenCalledWith(ADMIN_REFRESH_COOKIE, 'refresh-token', {
      ...COOKIE_OPTIONS,
      secure: true,
      sameSite: 'strict',
    });
  });

  it('clears the refresh cookie with matching options', () => {
    process.env.NODE_ENV = 'production';
    const res = {
      clearCookie: jest.fn(),
    } as unknown as Response;

    clearAdminRefreshCookie(res);

    expect(res.clearCookie).toHaveBeenCalledWith(ADMIN_REFRESH_COOKIE, {
      ...COOKIE_OPTIONS,
      secure: true,
      sameSite: 'strict',
    });
  });

  it('reads and decodes cookie values from the request header', () => {
    const req = {
      headers: {
        cookie: 'theme=dark; admin_refresh_token=refresh%3Dtoken%3Dvalue; session=abc',
      },
    } as Request;

    expect(getCookieValue(req, ADMIN_REFRESH_COOKIE)).toBe('refresh=token=value');
  });

  it('returns an empty string for an empty cookie value', () => {
    const req = {
      headers: {
        cookie: 'admin_refresh_token=',
      },
    } as Request;

    expect(getCookieValue(req, ADMIN_REFRESH_COOKIE)).toBe('');
  });

  it('returns null when the cookie header or cookie is missing', () => {
    const reqWithoutHeader = {
      headers: {},
    } as Request;
    const reqWithoutCookie = {
      headers: {
        cookie: 'theme=dark',
      },
    } as Request;

    expect(getCookieValue(reqWithoutHeader, ADMIN_REFRESH_COOKIE)).toBeNull();
    expect(getCookieValue(reqWithoutCookie, ADMIN_REFRESH_COOKIE)).toBeNull();
  });
});
