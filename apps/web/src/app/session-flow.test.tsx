import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from './App';
import { AuthProvider } from '../session/AuthProvider';
import { SESSION_STORAGE_KEY } from '../session/authSessionStorage';

// The whole app with only the network replaced: routing, guards and session state together.
vi.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children }: { children: ReactNode }) => children,
  useStripe: () => null,
  useElements: () => null,
  CardElement: () => null,
}));

const user = { id: 'user-1', email: 'jane@example.com', name: 'Jane', emailVerified: true, hasPassword: false };

type Reply = { status?: number; body?: unknown };
let replies: Record<string, Reply>;

function openApp(path: string, { signedIn }: { signedIn: boolean }) {
  window.history.replaceState(null, '', path);
  if (signedIn) {
    window.localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({ id: 'session-1', user }),
    );
  }
  return render(
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>,
  );
}

const address = () => `${window.location.pathname}${window.location.search}`;

async function signIn() {
  await screen.findByRole('heading', { name: 'Welcome back' });
  fireEvent.change(document.querySelector('input[type="email"]')!, { target: { value: user.email } });
  fireEvent.change(document.querySelector('input[type="password"]')!, { target: { value: 'password-1' } });
  fireEvent.submit(document.querySelector('form')!);
}

describe('session flow', () => {
  beforeEach(() => {
    window.localStorage.clear();
    replies = {
      'GET /api/users/me': { body: user },
      'POST /api/auth/login': { body: { user, access: 'access' } },
      'POST /api/auth/refresh': { body: { access: 'access' } },
      'POST /api/auth/logout': { status: 204 },
      'GET /api/users/credits': { body: { credits: 0 } },
      'GET /api/users/premium-pack': { body: { hasPremiumPack: false } },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const reply = replies[`${init.method ?? 'GET'} ${new URL(url, 'http://localhost').pathname}`] ?? { body: [] };
        const { status = 200, body } = reply;
        return new Response(status === 204 ? null : JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  test('returns to the requested page after signing in', async () => {
    openApp('/settings', { signedIn: false });
    await waitFor(() => expect(address()).toBe('/login'));

    await signIn();
    await waitFor(() => expect(address()).toBe('/settings'));
  });

  test('opens billing with the plan chosen on the landing page', async () => {
    openApp('/login?plan=sub.monthly', { signedIn: false });
    await screen.findByRole('heading', { name: 'Welcome back' });

    await signIn();
    await waitFor(() => expect(address()).toBe('/billing?plan=sub.monthly'));
  });

  test('sends a signed-in visitor of a pricing link straight to that plan', async () => {
    openApp('/signup?plan=sub.monthly', { signedIn: true });
    await waitFor(() => expect(address()).toBe('/billing?plan=sub.monthly'));
  });

  test('keeps the store subscription warning after deleting the account', async () => {
    replies['DELETE /api/settings/account'] = { body: { message: 'ok', activeStoreSubscriptions: ['APPLE'] } };
    openApp('/settings', { signedIn: true });

    fireEvent.click(await screen.findByRole('button', { name: 'Delete account' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete my account' }));

    expect(await screen.findByText(/Apple App Store subscription keeps billing/)).toBeInTheDocument();
    expect(address()).toBe('/login');
    expect(window.localStorage.getItem(SESSION_STORAGE_KEY)).toBeNull();
  });

  test('does not send the next user to the page where the last one logged out', async () => {
    openApp('/settings', { signedIn: true });
    fireEvent.click((await screen.findAllByRole('button', { name: 'Logout' })).at(-1)!);
    await waitFor(() => expect(address()).toBe('/login'));

    await signIn();
    await waitFor(() => expect(address()).toBe('/dashboard'));
    expect(await screen.findByRole('heading', { name: /^Hello/ })).toBeInTheDocument();
  });

  test('a revoked session ends once, without a refresh loop', async () => {
    replies['GET /api/users/me'] = { status: 401, body: { error: 'Expired' } };
    replies['POST /api/auth/refresh'] = { status: 401, body: { error: 'Revoked' } };
    openApp('/settings', { signedIn: true });

    await waitFor(() => expect(address()).toBe('/login'));
    const refreshes = vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('/auth/refresh'));
    expect(refreshes).toHaveLength(1);
  });
});
