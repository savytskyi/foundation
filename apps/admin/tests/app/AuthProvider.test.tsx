import { useEffect, useRef, useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../../src/app/AuthProvider';

vi.mock('../../src/sentry', () => ({
  clearSentryTrail: vi.fn(),
  captureAppError: vi.fn(),
}));

const adminUser = {
  id: 'admin-1',
  name: 'Ada Admin',
  email: 'ada@example.com',
  isStaff: true,
  adminRole: 'SUPER_ADMIN',
  adminMfaEnabled: true,
  isActive: true,
  emailVerified: true,
};

const sessionPayload = (accessToken: string) => ({
  accessToken,
  user: adminUser,
});

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function getHeader(callIndex: number, headerName: string) {
  const init = fetchMock.mock.calls[callIndex]?.[1] as RequestInit | undefined;
  return init?.headers instanceof Headers ? init.headers.get(headerName) : null;
}

const fetchMock = vi.fn<typeof fetch>();

function AuthProbe() {
  const { apiFetch, isAuthenticated, isBootstrapping, login, logout, sessionNotice, user, verifyMfaSetup } = useAuth();
  const [result, setResult] = useState('idle');
  const apiFetchChanges = useRef(0);

  useEffect(() => {
    apiFetchChanges.current += 1;
  }, [apiFetch]);

  return (
    <div>
      <div>{isBootstrapping ? 'loading' : 'ready'}</div>
      <div>{isAuthenticated ? 'signed-in' : 'signed-out'}</div>
      <div>{user?.name ?? 'no-user'}</div>
      <div>{user?.adminMfaEnabled ? 'mfa-enrolled' : 'mfa-missing'}</div>
      <div>notice: {sessionNotice ?? 'none'}</div>
      <button type="button" onClick={() => setResult(`apiFetch identities: ${apiFetchChanges.current}`)}>
        Count apiFetch
      </button>
      <button type="button" onClick={() => void login('ada@example.com', 'password-1', '123456').then(() => setResult('logged-in'))}>
        Login
      </button>
      <button
        type="button"
        onClick={() => {
          void apiFetch('/api/admin/users')
            .then(() => setResult('loaded'))
            .catch((error: unknown) => {
              setResult(error instanceof Error ? error.message : 'failed');
            });
        }}
      >
        Load users
      </button>
      <button
        type="button"
        onClick={() => {
          void Promise.all([apiFetch('/api/admin/users'), apiFetch('/api/admin/products')])
            .then(() => setResult('loaded-both'))
            .catch((error: unknown) => {
              setResult(error instanceof Error ? error.message : 'failed');
            });
        }}
      >
        Load two resources
      </button>
      <button
        type="button"
        onClick={() => {
          void logout()
            .then(() => setResult('logged-out'))
            .catch((error: unknown) => {
              setResult(error instanceof Error ? error.message : 'logout failed');
            });
        }}
      >
        Logout
      </button>
      <button
        type="button"
        onClick={() => {
          void verifyMfaSetup('123456', 'correct horse battery staple')
            .then(() => setResult('mfa-verified'))
            .catch((error: unknown) => {
              setResult(error instanceof Error ? error.message : 'verify failed');
            });
        }}
      >
        Verify MFA setup
      </button>
      <div>{result}</div>
    </div>
  );
}

function renderProvider() {
  return render(
    <AuthProvider>
      <AuthProbe />
    </AuthProvider>,
  );
}

describe('AuthProvider', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('restores an admin session from the refresh cookie', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(sessionPayload('access-1')));

    renderProvider();

    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();
    expect(screen.getByText('signed-in')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/auth/refresh',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
  });

  it('refreshes once and retries an authenticated request after a 401', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-1')))
      .mockResolvedValueOnce(jsonResponse({ error: 'Token expired' }, 401))
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-2')))
      .mockResolvedValueOnce(jsonResponse({ items: [], page: 1, pageSize: 20, total: 0 }));

    renderProvider();
    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /load users/i }));

    expect(await screen.findByText('loaded')).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/admin/auth/refresh',
      '/api/admin/users',
      '/api/admin/auth/refresh',
      '/api/admin/users',
    ]);
    expect(getHeader(1, 'Authorization')).toBe('Bearer access-1');
    expect(getHeader(3, 'Authorization')).toBe('Bearer access-2');
  });

  it('shares one refresh request when simultaneous API calls hit an expired token', async () => {
    let refreshCalls = 0;
    const retryRefreshResolvers: Array<() => void> = [];

    fetchMock.mockImplementation((input, init) => {
      const url = String(input);
      const authorization = init?.headers instanceof Headers ? init.headers.get('Authorization') : null;

      if (url === '/api/admin/auth/refresh') {
        refreshCalls += 1;

        if (refreshCalls === 1) {
          return Promise.resolve(jsonResponse(sessionPayload('access-1')));
        }

        return new Promise<Response>((resolve) => {
          retryRefreshResolvers.push(() => resolve(jsonResponse(sessionPayload('access-2'))));
        });
      }

      if ((url === '/api/admin/users' || url === '/api/admin/products') && authorization === 'Bearer access-1') {
        return Promise.resolve(jsonResponse({ error: 'Token expired' }, 401));
      }

      if ((url === '/api/admin/users' || url === '/api/admin/products') && authorization === 'Bearer access-2') {
        return Promise.resolve(jsonResponse({ ok: true }));
      }

      return Promise.reject(new Error(`Unexpected request: ${url}`));
    });

    renderProvider();
    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /load two resources/i }));

    await waitFor(() => expect(retryRefreshResolvers).toHaveLength(1));
    retryRefreshResolvers[0]();

    expect(await screen.findByText('loaded-both')).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/admin/auth/refresh')).toHaveLength(2);
    expect(
      fetchMock.mock.calls
        .filter(([url]) => url === '/api/admin/users' || url === '/api/admin/products')
        .map(([url, init]) => [
          url,
          init?.headers instanceof Headers ? init.headers.get('Authorization') : null,
        ]),
    ).toEqual([
      ['/api/admin/users', 'Bearer access-1'],
      ['/api/admin/products', 'Bearer access-1'],
      ['/api/admin/users', 'Bearer access-2'],
      ['/api/admin/products', 'Bearer access-2'],
    ]);
  });

  it('surfaces refresh failures during retry without clearing the current session', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-1')))
      .mockResolvedValueOnce(jsonResponse({ error: 'Token expired' }, 401))
      .mockResolvedValueOnce(jsonResponse({ error: 'Refresh service unavailable' }, 500));

    renderProvider();
    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /load users/i }));

    expect(await screen.findByText('Refresh service unavailable')).toBeInTheDocument();
    expect(screen.getByText('signed-in')).toBeInTheDocument();
    expect(screen.getByText('Ada Admin')).toBeInTheDocument();
  });

  it('clears the current session when a retry refresh is rejected as invalid', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-1')))
      .mockResolvedValueOnce(jsonResponse({ error: 'Token expired' }, 401))
      .mockResolvedValueOnce(jsonResponse({ error: 'Invalid refresh token' }, 401));

    renderProvider();
    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /load users/i }));

    expect(await screen.findByText('Token expired')).toBeInTheDocument();
    expect(screen.getByText('signed-out')).toBeInTheDocument();
    expect(screen.getByText('no-user')).toBeInTheDocument();
  });

  it('does not take a web page for a session when the API address is wrong', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<!doctype html><title>Panel</title>', { status: 200 }));

    renderProvider();

    expect(await screen.findByText(/notice: The server sent an unexpected answer/)).toBeInTheDocument();
    expect(screen.getByText('signed-out')).toBeInTheDocument();
  });

  it('does not take an empty answer for a session', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));

    renderProvider();

    expect(await screen.findByText(/notice: The server sent an unexpected answer/)).toBeInTheDocument();
    expect(screen.getByText('signed-out')).toBeInTheDocument();
  });

  it('does not repeat a request as another admin who signed in from a different tab', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-1')))
      .mockResolvedValueOnce(jsonResponse({ error: 'Token expired' }, 401))
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'other-access', user: { ...adminUser, id: 'admin-2' } }));

    renderProvider();
    await screen.findByText('signed-in');
    await userEvent.click(screen.getByRole('button', { name: 'Load users' }));

    expect(await screen.findByText(/notice: Another admin signed in with this browser/)).toBeInTheDocument();
    expect(screen.getByText('signed-out')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([
    ['an expired token', 401, undefined, 'Token expired'],
    ['a lost role', 403, 'ADMIN_ACCESS_REQUIRED', 'Admin access required'],
  ])('a late answer about %s to one admin does not touch the next one in this tab', async (_label, status, code, message) => {
    let answer!: (response: Response) => void;
    fetchMock
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-1')))
      .mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'other-access', user: { ...adminUser, id: 'admin-2', name: 'Bea Admin' } }))
      .mockResolvedValue(jsonResponse({}));

    renderProvider();
    await screen.findByText('signed-in');
    await userEvent.click(screen.getByRole('button', { name: 'Load users' }));
    await userEvent.click(screen.getByRole('button', { name: 'Logout' }));
    await screen.findByText('logged-out');
    await userEvent.click(screen.getByRole('button', { name: 'Login' }));
    await screen.findByText('Bea Admin');
    answer(jsonResponse({ error: message, code }, status));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByText('Bea Admin')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(4); // Not sent again as the next admin.
  });

  it('finishes bootstrapping when the initial refresh request fails unexpectedly', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Network unavailable'));

    renderProvider();

    await waitFor(() => expect(screen.getByText('ready')).toBeInTheDocument());
    expect(screen.getByText('signed-out')).toBeInTheDocument();
    expect(screen.getByText('no-user')).toBeInTheDocument();
  });

  it('leaves the admin signed out when refresh is rejected', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Invalid refresh token' }, 401));

    renderProvider();

    await waitFor(() => expect(screen.getByText('ready')).toBeInTheDocument());
    expect(screen.getByText('signed-out')).toBeInTheDocument();
    expect(screen.getByText('no-user')).toBeInTheDocument();
  });

  it('adopts the access token issued by MFA verification for the next request', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ accessToken: 'before-mfa', user: { ...adminUser, adminMfaEnabled: false } }))
      .mockResolvedValueOnce(jsonResponse(sessionPayload('after-mfa')))
      .mockResolvedValueOnce(jsonResponse({ items: [] }));

    renderProvider();
    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /verify mfa setup/i }));
    expect(await screen.findByText('mfa-verified')).toBeInTheDocument();
    expect(getHeader(1, 'Authorization')).toBe('Bearer before-mfa');

    await userEvent.click(screen.getByRole('button', { name: /load users/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(getHeader(2, 'Authorization')).toBe('Bearer after-mfa');
  });

  it('signs out when the backend asks for an MFA session', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-1')))
      .mockResolvedValueOnce(jsonResponse({ error: 'Admin MFA verification required', code: 'ADMIN_MFA_SESSION_REQUIRED' }, 403));

    renderProvider();
    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /load users/i }));

    expect(await screen.findByText('Admin MFA verification required')).toBeInTheDocument();
    expect(screen.getByText('signed-out')).toBeInTheDocument();
    expect(screen.getByText(/notice: This session did not pass the authenticator check/)).toBeInTheDocument();
  });

  it('does not create a new session when MFA verification runs without an active session', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: 'Invalid refresh token' }, 401))
      .mockResolvedValueOnce(jsonResponse({ error: 'Authentication required' }, 401))
      .mockResolvedValueOnce(jsonResponse({ error: 'Invalid refresh token' }, 401));

    renderProvider();
    await waitFor(() => expect(screen.getByText('ready')).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: /verify mfa setup/i }));

    expect(await screen.findByText('Authentication required')).toBeInTheDocument();
    expect(screen.getByText('signed-out')).toBeInTheDocument();
    expect(screen.getByText('no-user')).toBeInTheDocument();
  });

  it('clears the admin session when the account was disabled or its role was changed', async () => {
    // The backend raises tokenVersion, so the access token and the refresh cookie both stop working.
    fetchMock
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-1')));
    fetchMock.mockImplementation(async () => jsonResponse({ error: 'Invalid token' }, 401));

    renderProvider();
    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /load users/i }));

    expect(await screen.findByText('signed-out')).toBeInTheDocument();
    expect(screen.getByText('notice: Your session has ended. Please sign in again.')).toBeInTheDocument();
  });

  it('signs out when the account lost its admin access', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-1')))
      .mockResolvedValueOnce(jsonResponse({ error: 'Admin access required', code: 'ADMIN_ACCESS_REQUIRED' }, 403));

    renderProvider();
    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /load users/i }));

    expect(await screen.findByText('notice: This account no longer has admin access.')).toBeInTheDocument();
    expect(screen.getByText('signed-out')).toBeInTheDocument();
  });

  it('shows a permission error without signing the admin out', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-1')))
      .mockResolvedValueOnce(jsonResponse({ error: 'Insufficient admin permissions' }, 403));

    renderProvider();
    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /load users/i }));

    expect(await screen.findByText('Insufficient admin permissions')).toBeInTheDocument();
    expect(screen.getByText('signed-in')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('asks for MFA enrollment again when the backend removed it', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-1')))
      .mockResolvedValueOnce(jsonResponse({ error: 'Admin MFA enrollment required', code: 'ADMIN_MFA_ENROLLMENT_REQUIRED' }, 403));

    renderProvider();
    expect(await screen.findByText('mfa-enrolled')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /load users/i }));

    expect(await screen.findByText('mfa-missing')).toBeInTheDocument();
    expect(screen.getByText('signed-in')).toBeInTheDocument();
  });

  it('keeps the admin session when a protected action rejects the MFA code', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-1')))
      .mockResolvedValueOnce(jsonResponse({ error: 'Invalid admin MFA code' }, 403));

    renderProvider();
    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /load users/i }));

    expect(await screen.findByText('Invalid admin MFA code')).toBeInTheDocument();
    expect(screen.getByText('signed-in')).toBeInTheDocument();
    expect(screen.getByText('Ada Admin')).toBeInTheDocument();
  });

  it('keeps apiFetch stable across a token refresh, so pages do not reload', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-1')))
      .mockResolvedValueOnce(jsonResponse({ error: 'Token expired' }, 401))
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-2')))
      .mockResolvedValueOnce(jsonResponse({ items: [] }));

    renderProvider();
    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /load users/i }));
    expect(await screen.findByText('loaded')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /count apifetch/i }));

    expect(screen.getByText('apiFetch identities: 1')).toBeInTheDocument();
  });

  it('reuses a token that another request has already refreshed', async () => {
    let answerSlowRequest!: (response: Response) => void;
    fetchMock.mockImplementation(async (input, init) => {
      const authorization = (init?.headers as Headers).get('Authorization');
      if (input === '/api/admin/auth/refresh') {
        return jsonResponse(sessionPayload(authorization ? 'unexpected' : fetchMock.mock.calls.length === 1 ? 'access-1' : 'access-2'));
      }
      if (authorization === 'Bearer access-2') return jsonResponse({ ok: true });
      if (input === '/api/admin/products') return new Promise((resolve) => { answerSlowRequest = resolve; });
      return jsonResponse({ error: 'Token expired' }, 401);
    });

    renderProvider();
    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /load two resources/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5));
    answerSlowRequest(jsonResponse({ error: 'Token expired' }, 401));

    expect(await screen.findByText('loaded-both')).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/admin/auth/refresh')).toHaveLength(2);
  });

  it.each([
    ['a new session', () => jsonResponse(sessionPayload('access-2'))],
    ['a rejection', () => jsonResponse({ error: 'Invalid refresh token' }, 401)],
  ])('ignores %s from a refresh that finishes after logout', async (_label, refreshAnswer) => {
    let answerRefresh!: (response: Response) => void;
    fetchMock
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-1')))
      .mockResolvedValueOnce(jsonResponse({ error: 'Token expired' }, 401))
      .mockReturnValueOnce(new Promise((resolve) => { answerRefresh = resolve; }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    renderProvider();
    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /load users/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    await userEvent.click(screen.getByRole('button', { name: /logout/i }));
    expect(await screen.findByText('logged-out')).toBeInTheDocument();
    answerRefresh(refreshAnswer());

    expect(await screen.findByText('Token expired')).toBeInTheDocument();
    expect(screen.getByText('signed-out')).toBeInTheDocument();
    expect(screen.getByText('notice: none')).toBeInTheDocument();
  });

  it('logs out through the refresh cookie when the access token has expired', async () => {
    // The server accepts the cookie, so no refresh is needed first.
    fetchMock
      .mockResolvedValueOnce(jsonResponse(sessionPayload('expired-access')))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    renderProvider();
    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /logout/i }));

    expect(await screen.findByText('logged-out')).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/admin/auth/refresh', '/api/admin/auth/logout']);
    expect(fetchMock.mock.calls[1]?.[1]).toEqual(expect.objectContaining({ method: 'POST', credentials: 'include' }));
    expect(screen.getByText('signed-out')).toBeInTheDocument();
    expect(screen.getByText('notice: none')).toBeInTheDocument();
  });

  it.each([
    ['cannot be reached', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['refuses the logout', () => Promise.resolve(jsonResponse({ error: 'Invalid token' }, 401))],
  ])('does not sign back in after a reload when the server %s', async (_label, logoutAnswer) => {
    fetchMock.mockResolvedValueOnce(jsonResponse(sessionPayload('access-1'))).mockImplementationOnce(logoutAnswer);

    const { unmount } = renderProvider();
    expect(await screen.findByText('Ada Admin')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /logout/i }));

    expect(await screen.findByText(/notice: The server did not confirm the sign-out/)).toBeInTheDocument();
    expect(screen.getByText('signed-out')).toBeInTheDocument();

    // Reload: logout is tried again instead of a refresh.
    unmount();
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const reloaded = renderProvider();
    expect(await screen.findByText('ready')).toBeInTheDocument();
    expect(screen.getByText('signed-out')).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/admin/auth/logout']);

    // Once it is confirmed, the next load starts normally.
    reloaded.unmount();
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: 'Invalid refresh token' }, 401));
    renderProvider();
    expect(await screen.findByText('ready')).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/admin/auth/refresh']);
  });

  it('forgets an unconfirmed logout after a new sign-in', async () => {
    localStorage.setItem('admin.logoutPending', 'true');
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse(sessionPayload('access-1')));

    renderProvider();
    expect(await screen.findByText('ready')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Login' }));

    expect(await screen.findByText('logged-in')).toBeInTheDocument();
    expect(screen.getByText('notice: none')).toBeInTheDocument();
    expect(localStorage.getItem('admin.logoutPending')).toBeNull();
  });
});
