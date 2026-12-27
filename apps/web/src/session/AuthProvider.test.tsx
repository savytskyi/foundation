import { act, render, screen, waitFor } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { AuthProvider, useAuth } from './AuthProvider';
import { ApiError } from '../api/http';
import type { SessionResponse, User } from '../api/types';

const STORAGE_KEY = 'template-react-app.session';

const {
  attributionMock,
  forgetAttributionMock,
  mustReloadMock,
  startAnalyticsMock,
  updateConsentMock,
  confirmPasswordResetMock,
  requestJsonMock,
  exchangeAppleTokenMock,
  exchangeGoogleTokenMock,
  fetchCurrentUserMock,
  identifyUserMock,
  loginWithPasswordMock,
  logoutSessionMock,
  resetAnalyticsMock,
  refreshAccessTokenMock,
  registerWithPasswordMock,
  requestPasswordResetMock,
  requestPhoneCodeMock,
  syncUserAttributionMock,
  trackLoginSuccessMock,
  verifyPhoneCodeMock,
} = vi.hoisted(() => ({
  attributionMock: vi.fn(),
  forgetAttributionMock: vi.fn(),
  mustReloadMock: vi.fn(),
  startAnalyticsMock: vi.fn(),
  updateConsentMock: vi.fn(),
  confirmPasswordResetMock: vi.fn(),
  requestJsonMock: vi.fn(),
  exchangeAppleTokenMock: vi.fn(),
  exchangeGoogleTokenMock: vi.fn(),
  fetchCurrentUserMock: vi.fn(),
  identifyUserMock: vi.fn(),
  loginWithPasswordMock: vi.fn(),
  logoutSessionMock: vi.fn(),
  resetAnalyticsMock: vi.fn(),
  refreshAccessTokenMock: vi.fn(),
  registerWithPasswordMock: vi.fn(),
  requestPasswordResetMock: vi.fn(),
  requestPhoneCodeMock: vi.fn(),
  syncUserAttributionMock: vi.fn(),
  trackLoginSuccessMock: vi.fn(),
  verifyPhoneCodeMock: vi.fn(),
}));

vi.mock('../api/http', async () => {
  const actual = await vi.importActual<typeof import('../api/http')>('../api/http');
  return {
    ...actual,
    createJsonRequest: () => requestJsonMock,
  };
});

vi.mock('../api/auth', () => ({
  confirmPasswordReset: (...args: unknown[]) => confirmPasswordResetMock(...args),
  exchangeAppleToken: (...args: unknown[]) => exchangeAppleTokenMock(...args),
  exchangeGoogleToken: (...args: unknown[]) => exchangeGoogleTokenMock(...args),
  fetchCurrentUser: (...args: unknown[]) => fetchCurrentUserMock(...args),
  loginWithPassword: (...args: unknown[]) => loginWithPasswordMock(...args),
  logoutSession: (...args: unknown[]) => logoutSessionMock(...args),
  refreshAccessToken: (...args: unknown[]) => refreshAccessTokenMock(...args),
  registerWithPassword: (...args: unknown[]) => registerWithPasswordMock(...args),
  requestPasswordReset: (...args: unknown[]) => requestPasswordResetMock(...args),
  requestPhoneCode: (...args: unknown[]) => requestPhoneCodeMock(...args),
  verifyPhoneCode: (...args: unknown[]) => verifyPhoneCodeMock(...args),
}));

vi.mock('../api/user', () => ({
  syncUserAttribution: (...args: unknown[]) => syncUserAttributionMock(...args),
  updateConsent: (...args: unknown[]) => updateConsentMock(...args),
}));

vi.mock('../analytics/client', () => ({
  identifyUser: (...args: unknown[]) => identifyUserMock(...args),
  mustReload: () => mustReloadMock() as boolean,
  resetAnalytics: (...args: unknown[]) => resetAnalyticsMock(...args),
  startAnalytics: () => startAnalyticsMock(),
  trackLoginSuccess: (...args: unknown[]) => trackLoginSuccessMock(...args),
}));

vi.mock('../analytics/attribution', () => ({
  forgetAttribution: () => forgetAttributionMock(),
  getAttribution: () => attributionMock() as unknown,
}));

vi.mock('../config/env', async (importActual) => ({
  ...(await importActual<typeof import('../config/env')>()),
  hasOptionalAnalytics: () => true,
}));

const storage = new Map<string, string>();

function makeUser(name: string): User {
  return {
    id: name.toLowerCase().replace(/\s+/g, '-'),
    email: `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`,
    phoneNumber: '+15551234567',
    name,
    profilePhotoUrl: null,
    appleId: null,
    googleId: null,
    facebookId: null,
    bio: null,
    birthdate: null,
    emailVerified: true,
  };
}

function makeSession(
  name: string,
  overrides: Partial<SessionResponse> = {},
): SessionResponse {
  return {
    user: makeUser(name),
    access: `${name}-access`,
    ...overrides,
  };
}

/** What an earlier visit left behind. */
const stored = (user: User) => JSON.stringify({ id: 'session-1', user });

let latestAuth: ReturnType<typeof useAuth> | null = null;

function Probe() {
  latestAuth = useAuth();

  return (
    <div>
      <span data-testid="boot">{latestAuth.isBootstrapping ? 'booting' : 'ready'}</span>
      <span data-testid="user">{latestAuth.user?.name ?? 'none'}</span>
    </div>
  );
}

function renderProvider() {
  return render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
}

function OutsideProviderProbe() {
  useAuth();
  return null;
}

describe('AuthProvider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storage.clear();
    attributionMock.mockReturnValue(undefined);
    refreshAccessTokenMock.mockReset().mockResolvedValue({ access: 'stored-access' });
    logoutSessionMock.mockReset().mockResolvedValue(null);

    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: vi.fn((key: string) => storage.get(key) ?? null),
        setItem: vi.fn((key: string, value: string) => {
          storage.set(key, value);
        }),
        removeItem: vi.fn((key: string) => {
          storage.delete(key);
        }),
        clear: vi.fn(() => {
          storage.clear();
        }),
      },
    });
  });

  test('boots without a stored session and rejects authenticated requests', async () => {
    renderProvider();

    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));
    expect(screen.getByTestId('user')).toHaveTextContent('none');

    act(() => {
      latestAuth!.updateLocalUser(makeUser('Ignored User'));
    });
    expect(screen.getByTestId('user')).toHaveTextContent('none');

    await expect(latestAuth!.apiFetch('/api/protected')).rejects.toEqual(
      expect.objectContaining({ message: 'Authentication required', status: 401 }),
    );
  });

  test('ignores invalid stored session data', async () => {
    storage.set(STORAGE_KEY, 'not-json');
    renderProvider();

    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));
    expect(screen.getByTestId('user')).toHaveTextContent('none');
  });

  test('requires components to read auth state inside the provider', () => {
    expect(() => renderToStaticMarkup(<OutsideProviderProbe />)).toThrow('useAuth must be used within AuthProvider');
  });

  test('hydrates from a valid stored session', async () => {
    const storedUser = makeUser('Stored User');
    storage.set(
      STORAGE_KEY,
      stored(storedUser),
    );
    fetchCurrentUserMock.mockResolvedValueOnce(storedUser);

    renderProvider();

    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('Stored User'));
    expect(refreshAccessTokenMock).toHaveBeenCalledWith(requestJsonMock, 'stored-user', undefined);
    expect(fetchCurrentUserMock).toHaveBeenCalledWith(requestJsonMock, 'stored-access');
  });

  test('moves the tokens of an older version out of localStorage', async () => {
    const user = makeUser('Old User');
    storage.set(STORAGE_KEY, JSON.stringify({ accessToken: 'old-access', refreshToken: 'old-refresh', user }));
    fetchCurrentUserMock.mockResolvedValueOnce(user);

    renderProvider();

    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));
    expect(screen.getByTestId('user')).toHaveTextContent('Old User');
    expect(refreshAccessTokenMock).toHaveBeenCalledWith(requestJsonMock, 'old-user', 'old-refresh');
    expect(JSON.parse(storage.get(STORAGE_KEY)!)).toEqual({ id: 'legacy', user });
  });

  test('never writes a token to localStorage', async () => {
    loginWithPasswordMock.mockResolvedValueOnce(makeSession('Login User'));
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));
    await act(() => latestAuth!.login('jane@example.com', 'secret'));

    expect(screen.getByTestId('user')).toHaveTextContent('Login User');
    expect([...storage.values()].join()).not.toContain('access');
  });

  test('keeps the stored session when bootstrap hits a transient error', async () => {
    const storedUser = makeUser('Stored User');
    storage.set(
      STORAGE_KEY,
      stored(storedUser),
    );
    fetchCurrentUserMock.mockRejectedValueOnce(new Error('Server restarting'));

    renderProvider();

    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));
    expect(screen.getByTestId('user')).toHaveTextContent('Stored User');
    expect(storage.has(STORAGE_KEY)).toBe(true);
  });

  test('keeps the stored session when bootstrap refresh fails transiently', async () => {
    const storedUser = makeUser('Expired User');
    storage.set(
      STORAGE_KEY,
      stored(storedUser),
    );
    refreshAccessTokenMock.mockRejectedValueOnce(new Error('Server restarting'));

    renderProvider();

    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));
    expect(screen.getByTestId('user')).toHaveTextContent('Expired User');
    expect(storage.has(STORAGE_KEY)).toBe(true);

    // The next request gets a token first.
    requestJsonMock.mockReset().mockResolvedValueOnce({ ok: true });
    await act(async () => {
      await expect(latestAuth!.apiFetch('/api/protected')).resolves.toEqual({ ok: true });
    });
    const [, init] = requestJsonMock.mock.calls[0] as [string, RequestInit];
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer stored-access');
  });

  test('sends nothing without a token when the session turns out to be over', async () => {
    storage.set(STORAGE_KEY, stored(makeUser('Expired User')));
    refreshAccessTokenMock.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new ApiError('Over', 401, null));
    requestJsonMock.mockReset();
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));

    await act(async () => {
      await expect(latestAuth!.apiFetch('/api/protected')).rejects.toMatchObject({ status: 401 });
    });
    expect(requestJsonMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('user')).toHaveTextContent('none');
  });

  test('keeps the session when bootstrap gets a forbidden response', async () => {
    storage.set(
      STORAGE_KEY,
      stored(makeUser('Stored User')),
    );
    fetchCurrentUserMock.mockRejectedValueOnce(new ApiError('Forbidden', 403, null));

    renderProvider();

    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));
    expect(screen.getByTestId('user')).toHaveTextContent('Stored User');
    expect(storage.has(STORAGE_KEY)).toBe(true);
  });

  test.each([403, 429, 500, 503])('keeps the session when the token refresh fails with %i', async (status) => {
    storage.set(
      STORAGE_KEY,
      stored(makeUser('Stored User')),
    );
    fetchCurrentUserMock.mockResolvedValueOnce(makeUser('Stored User'));
    requestJsonMock.mockRejectedValueOnce(new ApiError('Expired', 401, null));
    refreshAccessTokenMock.mockResolvedValueOnce({ access: 'stored-access' }).mockRejectedValueOnce(new ApiError('Refresh unavailable', status, null));

    renderProvider();
    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));

    await expect(latestAuth!.apiFetch('/api/protected')).rejects.toMatchObject({ status });
    expect(screen.getByTestId('user')).toHaveTextContent('Stored User');
    expect(storage.has(STORAGE_KEY)).toBe(true);
  });

  describe('logging out', () => {
    const SIGN_OUT_KEY = 'template-react-app.sign-out';

    async function start() {
      storage.set(STORAGE_KEY, stored(makeUser('Stored User')));
      fetchCurrentUserMock.mockResolvedValueOnce(makeUser('Stored User'));
      renderProvider();
      await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));
    }

    test('names the user whose session ends', async () => {
      await start();
      await act(() => latestAuth!.logout());

      expect(logoutSessionMock).toHaveBeenCalledExactlyOnceWith(requestJsonMock, { userId: 'stored-user', accessToken: 'stored-access' });
      expect(storage.has(STORAGE_KEY)).toBe(false);
      expect(storage.has(SIGN_OUT_KEY)).toBe(false);
    });

    test('is finished later when the server could not be reached', async () => {
      logoutSessionMock.mockRejectedValue(new TypeError('Failed to fetch'));
      await start();
      await act(() => latestAuth!.logout());
      expect(screen.getByTestId('user')).toHaveTextContent('none');
      expect(storage.get(SIGN_OUT_KEY)).toBe('stored-user');

      logoutSessionMock.mockReset().mockResolvedValue(null);
      await act(async () => {
        window.dispatchEvent(new Event('online'));
      });
      expect(logoutSessionMock).toHaveBeenCalledWith(requestJsonMock, { userId: 'stored-user' });
      expect(storage.has(SIGN_OUT_KEY)).toBe(false);
    });

    test('is finished on the next visit, or by signing in again', async () => {
      storage.set(SIGN_OUT_KEY, 'ann');
      logoutSessionMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      loginWithPasswordMock.mockResolvedValueOnce(makeSession('Ann'));
      renderProvider();
      expect(logoutSessionMock).toHaveBeenCalledWith(requestJsonMock, { userId: 'ann' });
      await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));

      await act(() => latestAuth!.login('ann@example.com', 'secret'));
      expect(storage.has(SIGN_OUT_KEY)).toBe(false);
    });

    test('comes before signing in, so that its answer cannot remove the new cookie', async () => {
      await start();
      let answer!: (value: null) => void;
      logoutSessionMock.mockReset().mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      requestJsonMock.mockReset().mockResolvedValue({});
      loginWithPasswordMock.mockImplementationOnce(async (request: (path: string) => Promise<unknown>) => {
        await request('/api/auth/login');
        return makeSession('Ben');
      });

      let signIn!: Promise<void>;
      await act(async () => {
        void latestAuth!.logout();
        signIn = latestAuth!.login('ben@example.com', 'secret');
      });
      expect(requestJsonMock).not.toHaveBeenCalled();
      await act(async () => {
        answer(null);
        await signIn;
      });
      expect(requestJsonMock).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('user')).toHaveTextContent('Ben');
    });
  });

  test('a session that another tab replaced is refused here and followed', async () => {
    storage.set(STORAGE_KEY, stored(makeUser('Ann')));
    fetchCurrentUserMock.mockResolvedValueOnce(makeUser('Ann'));
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));

    // Ben signed in in another tab. The event about it has not arrived yet, and the cookie is Ben's.
    storage.set(STORAGE_KEY, JSON.stringify({ id: 'session-2', user: makeUser('Ben') }));
    requestJsonMock.mockReset().mockRejectedValueOnce(new ApiError('Expired', 401, null));
    refreshAccessTokenMock.mockRejectedValueOnce(new ApiError('Invalid refresh token', 401, null));
    await act(async () => {
      await expect(latestAuth!.apiFetch('/api/protected')).rejects.toMatchObject({ status: 401 });
    });

    expect(requestJsonMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('user')).toHaveTextContent('Ben');
    expect(storage.get(STORAGE_KEY)).toContain('session-2');
  });

  test('supports password login and registration', async () => {
    loginWithPasswordMock.mockResolvedValueOnce(makeSession('Login User'));
    registerWithPasswordMock.mockResolvedValueOnce(makeSession('Register User'));

    renderProvider();
    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));

    await act(async () => {
      await latestAuth!.login('jane@example.com', 'secret');
    });
    expect(screen.getByTestId('user')).toHaveTextContent('Login User');

    await act(async () => {
      await latestAuth!.register('Register User', 'register@example.com', 'secret');
    });
    expect(screen.getByTestId('user')).toHaveTextContent('Register User');
    expect(trackLoginSuccessMock).toHaveBeenCalledTimes(1);
    expect(trackLoginSuccessMock).toHaveBeenCalledWith('email');
  });

  test('does not block login when attribution sync fails', async () => {
    attributionMock.mockReturnValue({ utmSource: 'google' });
    loginWithPasswordMock.mockResolvedValueOnce(makeSession('Login User'));
    syncUserAttributionMock.mockRejectedValueOnce(new Error('Attribution sync failed'));

    renderProvider();
    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));

    await act(async () => {
      await latestAuth!.login('jane@example.com', 'secret');
    });

    expect(screen.getByTestId('user')).toHaveTextContent('Login User');
    expect(syncUserAttributionMock).toHaveBeenCalledWith(requestJsonMock, { utmSource: 'google' }, 'Login User-access');
    expect(identifyUserMock).toHaveBeenCalledWith('login-user');
    expect(trackLoginSuccessMock).toHaveBeenCalledWith('email');
  });

  test('supports phone and social auth actions plus local user updates', async () => {
    requestPhoneCodeMock.mockResolvedValueOnce({});
    verifyPhoneCodeMock.mockResolvedValueOnce(makeSession('Phone User'));
    exchangeGoogleTokenMock.mockResolvedValueOnce(makeSession('Google User'));
    exchangeAppleTokenMock.mockResolvedValueOnce(makeSession('Apple User'));

    renderProvider();
    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));

    await act(async () => {
      await latestAuth!.requestPhoneCode('+15551234567', 'turnstile-token');
    });
    expect(requestPhoneCodeMock).toHaveBeenCalledWith(expect.any(Function), '+15551234567', 'turnstile-token');

    await act(async () => {
      await latestAuth!.verifyPhoneCode('+15551234567', '123456');
    });
    expect(screen.getByTestId('user')).toHaveTextContent('Phone User');

    await act(async () => {
      await latestAuth!.loginWithGoogle('google-token');
    });
    expect(screen.getByTestId('user')).toHaveTextContent('Google User');

    await act(async () => {
      await latestAuth!.loginWithApple('apple-token', 'apple-nonce', 'Apple User');
    });
    expect(exchangeAppleTokenMock).toHaveBeenCalledWith(
      expect.any(Function),
      'apple-token',
      'apple-nonce',
      'Apple User',
      undefined,
    );
    expect(screen.getByTestId('user')).toHaveTextContent('Apple User');

    act(() => {
      latestAuth!.updateLocalUser(makeUser('Local Override User'));
    });
    expect(screen.getByTestId('user')).toHaveTextContent('Local Override User');
  });

  test('supports password reset requests and clears stale sessions after confirmation', async () => {
    storage.set(
      STORAGE_KEY,
      stored(makeUser('Stored User')),
    );
    fetchCurrentUserMock.mockResolvedValueOnce(makeUser('Stored User'));
    requestPasswordResetMock.mockResolvedValueOnce({});
    confirmPasswordResetMock.mockResolvedValueOnce({});

    renderProvider();
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('Stored User'));

    await act(async () => {
      await latestAuth!.requestPasswordReset('jane@example.com');
    });
    expect(requestPasswordResetMock).toHaveBeenCalledWith(expect.any(Function), 'jane@example.com');

    await act(async () => {
      await latestAuth!.confirmPasswordReset('uid', 'token', 'password123');
    });
    expect(confirmPasswordResetMock).toHaveBeenCalledWith(expect.any(Function), 'uid', 'token', 'password123');
    expect(screen.getByTestId('user')).toHaveTextContent('none');
    expect(storage.has(STORAGE_KEY)).toBe(false);
    expect(resetAnalyticsMock).toHaveBeenCalled();
  });

  test('skips login tracking for new-user auth responses', async () => {
    verifyPhoneCodeMock.mockResolvedValueOnce(makeSession('Phone User', { isNewUser: true }));
    exchangeGoogleTokenMock.mockResolvedValueOnce(makeSession('Google User', { isNewUser: true }));

    renderProvider();
    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));

    await act(async () => {
      await latestAuth!.verifyPhoneCode('+15551234567', '123456');
    });

    await act(async () => {
      await latestAuth!.loginWithGoogle('google-token');
    });

    expect(trackLoginSuccessMock).not.toHaveBeenCalled();
  });

  test('refreshes the profile and logs out', async () => {
    loginWithPasswordMock.mockResolvedValueOnce(makeSession('Login User'));
    requestJsonMock.mockResolvedValueOnce(makeUser('Profile Refresh User'));
    logoutSessionMock.mockResolvedValueOnce(null);

    renderProvider();
    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));

    await act(async () => {
      await latestAuth!.login('jane@example.com', 'secret');
    });
    expect(screen.getByTestId('user')).toHaveTextContent('Login User');

    await act(async () => {
      const refreshedUser = await latestAuth!.refreshProfile();
      expect(refreshedUser?.name).toBe('Profile Refresh User');
    });
    expect(screen.getByTestId('user')).toHaveTextContent('Profile Refresh User');

    await act(async () => {
      await latestAuth!.logout();
    });
    expect(screen.getByTestId('user')).toHaveTextContent('none');
  });

  test('retries authenticated requests after a 401 refresh and stays signed in on 403', async () => {
    storage.set(
      STORAGE_KEY,
      stored(makeUser('Retry User')),
    );
    fetchCurrentUserMock.mockResolvedValueOnce(makeUser('Retry User'));
    requestJsonMock
      .mockRejectedValueOnce(new ApiError('Expired', 401, null))
      .mockResolvedValueOnce({ ok: true })
      .mockRejectedValueOnce(new ApiError('Forbidden', 403, null))
      .mockRejectedValueOnce(new Error('Profile refresh failed'));
    refreshAccessTokenMock.mockResolvedValueOnce({ access: 'stored-access' }).mockResolvedValueOnce({ access: 'fresh-access' });

    renderProvider();
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('Retry User'));

    await expect(latestAuth!.apiFetch<{ ok: boolean }>('/api/protected')).resolves.toEqual({ ok: true });
    expect(refreshAccessTokenMock).toHaveBeenLastCalledWith(requestJsonMock, 'retry-user', undefined);

    await expect(latestAuth!.apiFetch('/api/forbidden')).rejects.toEqual(
      expect.objectContaining({ message: 'Forbidden', status: 403 }),
    );
    expect(screen.getByTestId('user')).toHaveTextContent('Retry User');
    expect(storage.has(STORAGE_KEY)).toBe(true);

    await act(async () => {
      const refreshedUser = await latestAuth!.refreshProfile();
      expect(refreshedUser).toBeNull();
    });
  });

  test('preserves the session when an authenticated request cannot refresh during a restart', async () => {
    requestJsonMock.mockReset();

    storage.set(
      STORAGE_KEY,
      stored(makeUser('Retry User')),
    );
    fetchCurrentUserMock.mockResolvedValueOnce(makeUser('Retry User'));
    requestJsonMock.mockRejectedValueOnce(new ApiError('Expired', 401, null));
    refreshAccessTokenMock.mockResolvedValueOnce({ access: 'stored-access' }).mockRejectedValueOnce(new Error('Server restarting'));

    renderProvider();
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('Retry User'));

    await expect(latestAuth!.apiFetch('/api/protected')).rejects.toThrow('Server restarting');
    expect(screen.getByTestId('user')).toHaveTextContent('Retry User');
    expect(storage.has(STORAGE_KEY)).toBe(true);
  });

  test('clears the session when a retried request finds the refresh token is invalid', async () => {
    storage.set(
      STORAGE_KEY,
      stored(makeUser('Retry User')),
    );
    fetchCurrentUserMock.mockResolvedValueOnce(makeUser('Retry User'));
    requestJsonMock.mockRejectedValueOnce(new ApiError('Expired', 401, null));
    refreshAccessTokenMock.mockResolvedValueOnce({ access: 'stored-access' }).mockRejectedValueOnce(new ApiError('Refresh expired', 401, null));

    renderProvider();
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('Retry User'));

    await expect(latestAuth!.apiFetch('/api/protected')).rejects.toEqual(
      expect.objectContaining({ message: 'Expired', status: 401 }),
    );

    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('none'));
    expect(refreshAccessTokenMock).toHaveBeenLastCalledWith(requestJsonMock, 'retry-user', undefined);
    expect(requestJsonMock).toHaveBeenCalledTimes(1);
    expect(storage.has(STORAGE_KEY)).toBe(false);
    expect(resetAnalyticsMock).toHaveBeenCalled();
  });

  test('a request that is refused after a logout does not renew anything', async () => {
    storage.set(STORAGE_KEY, stored(makeUser('Stored User')));
    fetchCurrentUserMock.mockResolvedValueOnce(makeUser('Stored User'));
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));

    let refuse!: (error: unknown) => void;
    requestJsonMock.mockReset().mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
    const request = expect(latestAuth!.apiFetch('/api/protected')).rejects.toMatchObject({ status: 401 });
    await act(() => latestAuth!.logout());
    refuse(new ApiError('Expired', 401, null));
    await request;

    expect(refreshAccessTokenMock).toHaveBeenCalledTimes(1); // At start-up.
    expect(storage.has(STORAGE_KEY)).toBe(false);
  });

  test('preserves sessions on non-auth API failures and supports logout with only stored state', async () => {
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));

    storage.set(
      STORAGE_KEY,
      stored(makeUser('Stored Only User')),
    );
    requestJsonMock.mockRejectedValueOnce(new Error('Backend unavailable'));

    await expect(latestAuth!.apiFetch('/api/protected')).rejects.toThrow('Backend unavailable');
    expect(storage.has(STORAGE_KEY)).toBe(true);

    logoutSessionMock.mockResolvedValueOnce(null);
    await act(async () => {
      await latestAuth!.logout();
    });

    expect(logoutSessionMock).toHaveBeenCalledWith(
      requestJsonMock,
      expect.objectContaining({ userId: 'stored-only-user' }),
    );
    expect(storage.has(STORAGE_KEY)).toBe(false);
  });

  test('logout is safe when no session exists anywhere', async () => {
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));

    await act(async () => {
      await latestAuth!.logout();
    });

    expect(logoutSessionMock).not.toHaveBeenCalled();
    expect(screen.getByTestId('user')).toHaveTextContent('none');
  });

  test('reuses an in-flight token refresh for parallel authenticated requests', async () => {
    storage.set(
      STORAGE_KEY,
      stored(makeUser('Retry User')),
    );
    fetchCurrentUserMock.mockResolvedValueOnce(makeUser('Retry User'));

    let resolveRefresh: ((value: { access: string }) => void) | undefined;
    refreshAccessTokenMock.mockResolvedValueOnce({ access: 'stored-access' }).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );
    requestJsonMock.mockImplementation(async (path: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const token = headers.get('Authorization');

      if (token === 'Bearer stored-access') {
        throw new ApiError('Expired', 401, null);
      }

      if (token === 'Bearer fresh-access') {
        return { path };
      }

      throw new Error(`Unexpected authorization header: ${token}`);
    });

    renderProvider();
    await waitFor(() => expect(screen.getByTestId('user')).toHaveTextContent('Retry User'));

    const firstRequest = latestAuth!.apiFetch<{ path: string }>('/api/first');
    const secondRequest = latestAuth!.apiFetch<{ path: string }>('/api/second');

    await waitFor(() => expect(refreshAccessTokenMock).toHaveBeenCalledTimes(2));
    resolveRefresh?.({ access: 'fresh-access' });

    await expect(firstRequest).resolves.toEqual({ path: '/api/first' });
    await expect(secondRequest).resolves.toEqual({ path: '/api/second' });
    expect(refreshAccessTokenMock).toHaveBeenLastCalledWith(requestJsonMock, 'retry-user', undefined);
    expect(fetchCurrentUserMock).toHaveBeenCalledTimes(1);
    expect(requestJsonMock).toHaveBeenCalledTimes(4);
  });

  test('does not update auth state after unmounting during bootstrap', async () => {
    const storedUser = makeUser('Stored User');
    storage.set(
      STORAGE_KEY,
      stored(storedUser),
    );

    let resolveFetch: ((user: User) => void) | undefined;
    fetchCurrentUserMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const view = renderProvider();
    await waitFor(() => expect(fetchCurrentUserMock).toHaveBeenCalled());
    view.unmount();

    resolveFetch?.(makeUser('Recovered User'));
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.queryByTestId('boot')).toBeNull();
  });

  test('does not update bootstrap state after unmounting with no stored session', async () => {
    const view = renderProvider();

    view.unmount();
    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchCurrentUserMock).not.toHaveBeenCalled();
  });

  describe('sessions that change while a request is on its way', () => {
    function deferred<T>() {
      let resolve!: (value: T) => void;
      let reject!: (error: unknown) => void;
      const promise = new Promise<T>((onResolve, onReject) => {
        resolve = onResolve;
        reject = onReject;
      });
      return { promise, resolve, reject };
    }

    async function signInAs(name: string) {
      loginWithPasswordMock.mockResolvedValueOnce(makeSession(name));
      await act(async () => {
        await latestAuth!.login('someone@example.com', 'secret');
      });
    }

    beforeEach(async () => {
      requestJsonMock.mockReset();
      refreshAccessTokenMock.mockReset();
      fetchCurrentUserMock.mockReset();
      logoutSessionMock.mockReset().mockResolvedValue(null);
      renderProvider();
      await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));
      await signInAs('Ann');
    });

    test('a refresh that finishes after logout does not sign the user back in', async () => {
      const refresh = deferred<{ access: string }>();
      requestJsonMock.mockRejectedValueOnce(new ApiError('Expired', 401, null));
      refreshAccessTokenMock.mockReturnValueOnce(refresh.promise);

      const request = latestAuth!.apiFetch('/api/protected');
      const failure = expect(request).rejects.toMatchObject({ status: 401 });
      await waitFor(() => expect(refreshAccessTokenMock).toHaveBeenCalled());
      await act(async () => {
        await latestAuth!.logout();
        refresh.resolve({ access: 'late-access' });
        await failure;
      });

      expect(screen.getByTestId('user')).toHaveTextContent('none');
      expect(storage.has(STORAGE_KEY)).toBe(false);
    });

    test('never repeats one account\'s request with the tokens of the next account', async () => {
      const first = deferred<never>();
      requestJsonMock.mockReturnValueOnce(first.promise);
      const failure = expect(latestAuth!.apiFetch('/api/protected')).rejects.toMatchObject({ status: 401 });

      await signInAs('Ben');
      first.reject(new ApiError('Expired', 401, null));
      await failure;

      expect(requestJsonMock).toHaveBeenCalledTimes(1);
      expect(refreshAccessTokenMock).not.toHaveBeenCalled();
      expect(screen.getByTestId('user')).toHaveTextContent('Ben');
    });

    test('a refresh rejected for the old account leaves the new account signed in', async () => {
      const refresh = deferred<never>();
      requestJsonMock.mockRejectedValueOnce(new ApiError('Expired', 401, null));
      refreshAccessTokenMock.mockReturnValueOnce(refresh.promise);
      const failure = expect(latestAuth!.apiFetch('/api/protected')).rejects.toMatchObject({ status: 401 });
      await waitFor(() => expect(refreshAccessTokenMock).toHaveBeenCalled());

      await signInAs('Ben');
      refresh.reject(new ApiError('Revoked', 401, null));
      await failure;

      expect(screen.getByTestId('user')).toHaveTextContent('Ben');
      expect(requestJsonMock).toHaveBeenCalledTimes(1);
    });

    test('an old refresh that ends late does not disturb the refresh of the next account', async () => {
      const annRefresh = deferred<never>();
      const benRefresh = deferred<{ access: string }>();
      requestJsonMock.mockImplementation(async (_path: string, init: RequestInit) => {
        if (new Headers(init.headers).get('Authorization') !== 'Bearer ben-fresh') {
          throw new ApiError('Expired', 401, null);
        }
        return { ok: true };
      });
      refreshAccessTokenMock.mockReturnValueOnce(annRefresh.promise).mockReturnValueOnce(benRefresh.promise);

      const annFailure = expect(latestAuth!.apiFetch('/api/ann')).rejects.toMatchObject({ status: 401 });
      await waitFor(() => expect(refreshAccessTokenMock).toHaveBeenCalledTimes(1));
      await signInAs('Ben');
      const first = latestAuth!.apiFetch('/api/one');
      await waitFor(() => expect(refreshAccessTokenMock).toHaveBeenCalledTimes(2));
      annRefresh.reject(new ApiError('Revoked', 401, null));
      await annFailure;
      const second = latestAuth!.apiFetch('/api/two');
      await act(async () => benRefresh.resolve({ access: 'ben-fresh' }));

      await expect(Promise.all([first, second])).resolves.toEqual([{ ok: true }, { ok: true }]);
      expect(refreshAccessTokenMock).toHaveBeenCalledTimes(2);
    });

    test('continues with the token another request already refreshed', async () => {
      const slow = deferred<never>();
      requestJsonMock
        .mockReturnValueOnce(slow.promise)
        .mockRejectedValueOnce(new ApiError('Expired', 401, null))
        .mockResolvedValue({ ok: true });
      refreshAccessTokenMock.mockResolvedValueOnce({ access: 'fresh' });

      const late = latestAuth!.apiFetch('/api/slow');
      await act(async () => {
        await latestAuth!.apiFetch('/api/fast');
      });
      slow.reject(new ApiError('Expired', 401, null));

      await expect(late).resolves.toEqual({ ok: true });
      expect(refreshAccessTokenMock).toHaveBeenCalledTimes(1);
    });

    test('a refresh token the server calls malformed ends the session', async () => {
      requestJsonMock.mockRejectedValueOnce(new ApiError('Expired', 401, null));
      refreshAccessTokenMock.mockRejectedValueOnce(new ApiError('Invalid refresh token', 400, null));

      await act(async () => {
        await expect(latestAuth!.apiFetch('/api/protected')).rejects.toMatchObject({ status: 401 });
      });

      expect(screen.getByTestId('user')).toHaveTextContent('none');
    });

    test('a late profile of the previous account does not replace the current one', async () => {
      const profile = deferred<User>();
      requestJsonMock.mockReturnValueOnce(profile.promise);
      const refreshed = latestAuth!.refreshProfile();

      await signInAs('Ben');
      profile.resolve(makeUser('Ann'));

      await expect(refreshed).resolves.toBeNull();
      expect(screen.getByTestId('user')).toHaveTextContent('Ben');
    });

    test('follows sign-in, token refresh and sign-out in other tabs', () => {
      const notify = (key: string | null) =>
        act(() => {
          window.dispatchEvent(new StorageEvent('storage', { key }));
        });

      storage.set(
        STORAGE_KEY,
        stored(makeUser('Ben')),
      );
      notify('something-else');
      expect(screen.getByTestId('user')).toHaveTextContent('Ann');

      resetAnalyticsMock.mockClear();
      notify(STORAGE_KEY);
      expect(screen.getByTestId('user')).toHaveTextContent('Ben');
      expect(resetAnalyticsMock).toHaveBeenCalledTimes(1);
      expect(identifyUserMock).toHaveBeenLastCalledWith('ben');

      notify(STORAGE_KEY); // Same account, new tokens.
      expect(resetAnalyticsMock).toHaveBeenCalledTimes(1);

      storage.clear();
      notify(null);
      expect(screen.getByTestId('user')).toHaveTextContent('none');
    });

    test.each([
      ['the server is unreachable', new TypeError('Failed to fetch')],
      ['the session was already over', new ApiError('Expired', 401, null)],
    ])('signs out on this device even when %s', async (_label, error) => {
      logoutSessionMock.mockReset().mockRejectedValue(error);
      refreshAccessTokenMock.mockRejectedValue(new ApiError('Revoked', 401, null));

      await act(async () => {
        await latestAuth!.logout();
      });

      expect(screen.getByTestId('user')).toHaveTextContent('none');
      expect(latestAuth!.signOut).toEqual({ notice: undefined });
    });

  });

  test.each([
    ['a session that ended', new ApiError('Revoked', 401, null), 'none'],
    ['an unavailable server', new ApiError('Unavailable', 503, null), 'Stored User'],
  ])('handles %s right after the refresh at start-up', async (_label, error, expected) => {
    storage.set(
      STORAGE_KEY,
      stored(makeUser('Stored User')),
    );
    fetchCurrentUserMock.mockReset().mockRejectedValueOnce(error);
    refreshAccessTokenMock.mockReset().mockResolvedValueOnce({ access: 'new' });

    renderProvider();

    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));
    expect(screen.getByTestId('user')).toHaveTextContent(expected);
  });

  test('does not sign the user back in when they log out while the start-up refresh loads the profile', async () => {
    storage.set(
      STORAGE_KEY,
      stored(makeUser('Stored User')),
    );
    let resolveUser!: (user: User) => void;
    fetchCurrentUserMock
      .mockReset()
      .mockReturnValueOnce(new Promise((resolve) => (resolveUser = resolve)));
    refreshAccessTokenMock.mockReset().mockResolvedValueOnce({ access: 'new' });
    logoutSessionMock.mockReset().mockResolvedValue(null);

    renderProvider();
    await waitFor(() => expect(fetchCurrentUserMock).toHaveBeenCalledTimes(1));
    await act(async () => {
      await latestAuth!.logout();
      resolveUser(makeUser('Stored User'));
    });

    expect(screen.getByTestId('user')).toHaveTextContent('none');
    expect(storage.has(STORAGE_KEY)).toBe(false);
  });

  test('uses the new session when the same user signed in again during a refresh', async () => {
    requestJsonMock.mockReset().mockRejectedValueOnce(new ApiError('Expired', 401, null)).mockResolvedValueOnce({ ok: true });
    let rejectRefresh!: (error: unknown) => void;
    refreshAccessTokenMock.mockReset().mockReturnValueOnce(new Promise((_, reject) => (rejectRefresh = reject)));
    loginWithPasswordMock
      .mockResolvedValueOnce(makeSession('Ann'))
      .mockResolvedValueOnce(makeSession('Ann', { access: 'second-access' }));
    renderProvider();
    await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));
    await act(() => latestAuth!.login('ann@example.com', 'secret'));

    const request = latestAuth!.apiFetch('/api/protected');
    await waitFor(() => expect(refreshAccessTokenMock).toHaveBeenCalled());
    await act(() => latestAuth!.login('ann@example.com', 'secret'));
    rejectRefresh(new ApiError('Revoked', 401, null));

    await expect(request).resolves.toEqual({ ok: true });
    const [, init] = requestJsonMock.mock.calls[1] as [string, RequestInit];
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer second-access');
    expect(screen.getByTestId('user')).toHaveTextContent('Ann');
  });

  test('a late 401 at start-up does not end the session of the next user', async () => {
    storage.set(
      STORAGE_KEY,
      stored(makeUser('Stored User')),
    );
    let rejectUser!: (error: unknown) => void;
    fetchCurrentUserMock
      .mockReset()
      .mockReturnValueOnce(new Promise((_, reject) => (rejectUser = reject)));
    refreshAccessTokenMock.mockReset().mockResolvedValueOnce({ access: 'new' });
    loginWithPasswordMock.mockResolvedValueOnce(makeSession('Ben'));

    renderProvider();
    await waitFor(() => expect(fetchCurrentUserMock).toHaveBeenCalledTimes(1));
    await act(() => latestAuth!.login('ben@example.com', 'secret'));
    await act(async () => rejectUser(new ApiError('Revoked', 401, null)));

    expect(screen.getByTestId('user')).toHaveTextContent('Ben');
    expect(storage.has(STORAGE_KEY)).toBe(true);
  });

  describe('privacy choice', () => {
    const CONSENT_KEY = 'template-react-app.consent';
    const yes = { analytics: true, marketing: true };
    const no = { analytics: false, marketing: false };
    const attribution = { utmSource: 'google' };
    const given = (choice: object) => storage.set(CONSENT_KEY, JSON.stringify({ version: 1, ...choice }));
    const storedChoice = () => JSON.parse(storage.get(CONSENT_KEY) ?? 'null') as unknown;

    async function start(session?: SessionResponse) {
      if (session) {
        storage.set(STORAGE_KEY, stored(session.user));
        refreshAccessTokenMock.mockResolvedValue({ access: session.access });
        fetchCurrentUserMock.mockReset().mockResolvedValueOnce(session.user);
      }
      renderProvider();
      await waitFor(() => expect(screen.getByTestId('boot')).toHaveTextContent('ready'));
      expect(startAnalyticsMock).toHaveBeenCalled();
    }
    const annWith = (consent: typeof yes | null) => makeSession('Ann', { user: { ...makeUser('Ann'), consent } });

    beforeEach(() => {
      attributionMock.mockReturnValue(attribution);
      updateConsentMock.mockReset().mockResolvedValue({});
      syncUserAttributionMock.mockReset().mockResolvedValue({});
      requestJsonMock.mockReset().mockResolvedValue({});
    });

    test('is settled and analytics is on before the user of an earlier visit is named', async () => {
      given({ ...yes, owner: 'ann', synced: true });
      let choiceAtStart: unknown;
      startAnalyticsMock.mockImplementationOnce(() => (choiceAtStart = storedChoice()));
      await start(annWith(no));
      expect(choiceAtStart).toMatchObject(no);
      expect(startAnalyticsMock.mock.invocationCallOrder[0]).toBeLessThan(identifyUserMock.mock.invocationCallOrder[0]);
    });

    test('of a visitor goes along with a new account', async () => {
      given({ ...yes, owner: null, synced: false });
      registerWithPasswordMock.mockResolvedValueOnce(annWith(yes));
      await start();
      await act(() => latestAuth!.register('Ann', 'ann@example.com', 'secret'));

      expect(registerWithPasswordMock).toHaveBeenCalledWith(expect.any(Function), 'Ann', 'ann@example.com', 'secret', { consent: yes, attribution });
      expect(storedChoice()).toMatchObject({ ...yes, owner: 'ann', synced: true });
      expect(updateConsentMock).not.toHaveBeenCalled();
    });

    test('of a user who left is not used for the next one', async () => {
      given({ ...yes, owner: 'ben', synced: true });
      loginWithPasswordMock.mockResolvedValueOnce(annWith(null));
      await start();
      await act(() => latestAuth!.login('ann@example.com', 'secret'));

      expect(loginWithPasswordMock).toHaveBeenCalledWith(expect.any(Function), 'ann@example.com', 'secret', undefined);
      expect(storedChoice()).toBeNull();
    });

    test('is told to an account that has none, before anything else is', async () => {
      given({ ...yes, owner: null, synced: false });
      await start(annWith(null));

      await waitFor(() => expect(syncUserAttributionMock).toHaveBeenCalledWith(requestJsonMock, attribution, 'Ann-access'));
      expect(updateConsentMock).toHaveBeenCalledWith(requestJsonMock, yes, 'Ann-access');
      expect(updateConsentMock.mock.invocationCallOrder[0]).toBeLessThan(syncUserAttributionMock.mock.invocationCallOrder[0]);
      expect(storedChoice()).toMatchObject({ synced: true });
    });

    test('stays open when the account could not be told, and nothing else is sent', async () => {
      given({ ...yes, owner: null, synced: false });
      updateConsentMock.mockRejectedValue(new Error('offline'));
      await start(annWith(null));
      await act(async () => {});

      expect(syncUserAttributionMock).not.toHaveBeenCalled();
      expect(storedChoice()).toMatchObject({ owner: 'ann', synced: false });
    });

    test('never sends what belongs to the next user with the tokens of the last', async () => {
      given({ ...yes, owner: null, synced: false });
      let answer!: (value: unknown) => void;
      updateConsentMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      await start(annWith(null));
      await act(() => latestAuth!.logout());
      await act(async () => answer({}));

      expect(syncUserAttributionMock).not.toHaveBeenCalled();
      expect(forgetAttributionMock).toHaveBeenCalled();
    });

    test('without an account stays in this browser', async () => {
      await start();
      await act(() => latestAuth!.saveConsent(yes));
      expect(storedChoice()).toEqual({ version: 1, ...yes, owner: null, synced: false });
      expect(requestJsonMock).not.toHaveBeenCalled();
    });

    test('with an account is stored there too', async () => {
      await start(annWith(no));
      syncUserAttributionMock.mockClear().mockRejectedValueOnce(new Error('offline'));
      identifyUserMock.mockClear();
      await act(() => latestAuth!.saveConsent(yes));

      expect(requestJsonMock).toHaveBeenCalledWith('/api/users/consent', expect.objectContaining({ method: 'PUT', body: JSON.stringify(yes) }));
      expect(storedChoice()).toMatchObject({ ...yes, owner: 'ann', synced: true });
      expect(identifyUserMock).toHaveBeenCalledWith('ann');
      expect(syncUserAttributionMock).toHaveBeenCalledWith(expect.any(Function), attribution);

      attributionMock.mockReturnValue(undefined);
      await act(() => latestAuth!.saveConsent(no));
      expect(syncUserAttributionMock).toHaveBeenCalledTimes(1);
    });

    test('counts here at once, also when the account cannot be told', async () => {
      await start(annWith(yes));
      requestJsonMock.mockRejectedValueOnce(new Error('offline'));
      await act(async () => {
        await expect(latestAuth!.saveConsent(no)).rejects.toThrow('offline');
      });
      expect(storedChoice()).toMatchObject({ ...no, owner: 'ann', synced: false });
    });

    test('identifies nobody when the user left while it was being saved', async () => {
      await start(annWith(yes));
      identifyUserMock.mockClear();
      let answer!: (value: unknown) => void;
      requestJsonMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
      const saving = latestAuth!.saveConsent(yes);
      await act(() => latestAuth!.logout());
      await act(async () => {
        answer({});
        await saving;
      });
      expect(identifyUserMock).not.toHaveBeenCalled();
    });

    test('ends the previous session first when another account signs in over it', async () => {
      await start(annWith(yes));
      resetAnalyticsMock.mockClear();
      loginWithPasswordMock.mockResolvedValueOnce(makeSession('Ben'));
      await act(() => latestAuth!.login('ben@example.com', 'secret'));

      expect(resetAnalyticsMock).toHaveBeenCalledTimes(1);
      expect(resetAnalyticsMock.mock.invocationCallOrder[0]).toBeLessThan(identifyUserMock.mock.invocationCallOrder.at(-1)!);
      expect(identifyUserMock).toHaveBeenLastCalledWith('ben');
    });

    test('loads the page again after a withdrawal, to get rid of the running SDKs', async () => {
      await start();
      const reload = vi.fn();
      vi.stubGlobal('location', { ...window.location, reload });
      mustReloadMock.mockReturnValueOnce(true);
      await act(() => latestAuth!.saveConsent(no));
      vi.unstubAllGlobals();
      expect(reload).toHaveBeenCalledTimes(1);
    });
  });
});
