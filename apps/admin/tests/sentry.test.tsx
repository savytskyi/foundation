import { act, render } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const scope = vi.hoisted(() => ({ setTag: vi.fn(), setContext: vi.fn(), clearBreadcrumbs: vi.fn() }));
const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  setTag: vi.fn(),
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  breadcrumbsIntegration: vi.fn(() => ({ name: 'Breadcrumbs', isOurs: true })),
}));
vi.mock('@sentry/react', () => ({
  ...sentry,
  getIsolationScope: () => scope,
  getCurrentScope: () => scope,
  withScope: (callback: (value: typeof scope) => void) => callback(scope),
}));

async function load(dsn = 'https://key@dsn.example.com/1') {
  vi.resetModules();
  vi.stubEnv('VITE_SENTRY_DSN', dsn);
  return import('../src/sentry');
}

type Options = {
  sendDefaultPii: boolean;
  integrations: (defaults: Array<{ name: string }>) => Array<{ name: string }>;
  beforeSend: (event: Record<string, unknown>) => Record<string, unknown>;
  beforeBreadcrumb: (breadcrumb: Record<string, unknown>) => Record<string, unknown>;
};
const options = () => sentry.init.mock.calls[0][0] as Options;

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe('error reports', () => {
  test('are off without a DSN', async () => {
    const { captureAppError, clearSentryTrail, initializeSentry, SentryRouteTracker } = await load('');
    initializeSentry();
    captureAppError(new Error('x'), 'checkout');
    clearSentryTrail();
    render(<MemoryRouter><SentryRouteTracker /></MemoryRouter>);

    expect(sentry.init).not.toHaveBeenCalled();
    expect(sentry.captureException).not.toHaveBeenCalled();
    expect(scope.clearBreadcrumbs).not.toHaveBeenCalled();
    expect(sentry.setTag).not.toHaveBeenCalled();
  });

  test('start once, without visits, clicks, console output or locale', async () => {
    const { initializeSentry } = await load();
    initializeSentry();
    initializeSentry();

    expect(sentry.init).toHaveBeenCalledTimes(1);
    expect(options().sendDefaultPii).toBe(false);
    expect(options().integrations(['Dedupe', 'BrowserSession', 'CultureContext', 'Breadcrumbs'].map((name) => ({ name }))))
      .toEqual([{ name: 'Dedupe' }, { name: 'Breadcrumbs', isOurs: true }]);
    expect(sentry.breadcrumbsIntegration).toHaveBeenCalledWith({ console: false, dom: false });
  });

  test.each([[true, 'development'], [false, 'production']])('name the environment (DEV is %s)', async (isDev, environment) => {
    vi.stubEnv('DEV', isDev);
    const { initializeSentry } = await load();
    initializeSentry();
    expect(sentry.init).toHaveBeenCalledWith(expect.objectContaining({ environment, dsn: 'https://key@dsn.example.com/1' }));
  });

  test('are off when the variable is missing', async () => {
    vi.resetModules();
    const { initializeSentry } = await import('../src/sentry');
    initializeSentry();
    expect(sentry.init).not.toHaveBeenCalled();
  });

  test('say what broke, not who it was', async () => {
    const { initializeSentry } = await load();
    initializeSentry();
    const deep = Array.from({ length: 12 }).reduce<unknown>((inner) => ({ inner }), 'end');

    expect(options().beforeSend({
      user: { id: 'user-1', email: 'ada@example.com' },
      request: {
        url: 'https://app.example.com/auth/reset-password/uid/token?x=1',
        headers: { 'User-Agent': 'Browser 1', Referer: 'https://app.example.com/?secret' },
        data: 'secret',
      },
      exception: { values: [{ type: 'Error', value: 'ada@example.com exists' }] },
      contexts: { details: { status: 409, code: null } },
      extra: deep,
    })).toEqual({
      request: { url: 'https://app.example.com/auth/reset-password/:uid/:token', headers: { 'User-Agent': 'Browser 1' } },
      exception: { values: [{ type: 'Error', value: '[email] exists' }] },
      contexts: { details: { status: 409, code: null } },
      extra: deep,
    });
    expect(options().beforeSend({ message: 'x' })).toEqual({ message: 'x' });
    expect(options().beforeSend({ request: {} })).toEqual({ request: { url: '', headers: { 'User-Agent': '' } } });
    expect(options().beforeBreadcrumb({ category: 'navigation', data: { to: '/billing?plan=pro' } }))
      .toEqual({ category: 'navigation', data: { to: '/billing' } });
  });

  test('carry the place and simple details', async () => {
    const { captureAppError } = await load();
    const error = new Error('Checkout failed');
    captureAppError(error, 'checkout', { status: 500 });
    captureAppError('bad payload', 'checkout');

    expect(sentry.captureException).toHaveBeenCalledWith(error);
    expect(sentry.captureMessage).toHaveBeenCalledWith('Non-error captured in checkout: bad payload');
    expect(scope.setTag).toHaveBeenCalledWith('app.context', 'checkout');
    expect(scope.setContext.mock.calls).toEqual([['details', { status: 500 }]]);
  });

  test('forget the trail of a user who leaves', async () => {
    const { clearSentryTrail, initializeSentry } = await load();
    initializeSentry();
    clearSentryTrail();
    expect(scope.clearBreadcrumbs).toHaveBeenCalledTimes(2);
  });

  test('name the current page without query or one-time tokens', async () => {
    const { SentryRouteTracker } = await load();
    let navigate: ReturnType<typeof useNavigate>;
    function Navigator() {
      navigate = useNavigate();
      return <SentryRouteTracker />;
    }
    render(<MemoryRouter initialEntries={['/billing?tab=invoices']}><Navigator /></MemoryRouter>);
    act(() => void navigate('/auth/reset-password/uid/token?x=1'));

    expect(sentry.setTag.mock.calls).toEqual([['route', '/billing'], ['route', '/auth/reset-password/:uid/:token']]);
  });
});
