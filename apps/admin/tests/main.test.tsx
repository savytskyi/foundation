import { isValidElement, type PropsWithChildren, type ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createRoot: vi.fn(),
  rootRender: vi.fn(),
  initializeSentry: vi.fn(),
}));

vi.mock('react-dom/client', () => ({
  default: {
    createRoot: mocks.createRoot,
  },
}));

vi.mock('@sentry/react', () => ({
  ErrorBoundary: ({ children, fallback }: PropsWithChildren<{ fallback: ReactNode }>) => (
    <div data-testid="sentry-boundary" data-fallback={isValidElement(fallback) ? 'configured' : 'missing'}>
      {children}
    </div>
  ),
}));

vi.mock('../src/sentry', () => ({
  initializeSentry: mocks.initializeSentry,
  SentryRouteTracker: () => <div data-testid="route-tracker" />,
}));

vi.mock('../src/app/AuthProvider', () => ({
  AuthProvider: ({ children }: PropsWithChildren) => <div data-testid="auth-provider">{children}</div>,
}));

vi.mock('../src/app/App', () => ({
  App: () => <div data-testid="app" />,
}));

describe('main entrypoint', () => {
  beforeEach(() => {
    vi.resetModules();
    mocks.createRoot.mockReset();
    mocks.rootRender.mockReset();
    mocks.initializeSentry.mockReset();
    mocks.createRoot.mockReturnValue({ render: mocks.rootRender });
    document.body.innerHTML = '<div id="root"></div>';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('initializes Sentry and mounts the admin app shell into the root element', async () => {
    await import('../src/main');

    const rootElement = document.getElementById('root');
    expect(mocks.initializeSentry).toHaveBeenCalledTimes(1);
    expect(mocks.createRoot).toHaveBeenCalledWith(rootElement);
    expect(mocks.rootRender).toHaveBeenCalledTimes(1);

    render(mocks.rootRender.mock.calls[0][0]);

    expect(screen.getByTestId('route-tracker')).toBeInTheDocument();
    expect(screen.getByTestId('sentry-boundary')).toHaveAttribute('data-fallback', 'configured');
    expect(screen.getByTestId('auth-provider')).toBeInTheDocument();
    expect(screen.getByTestId('app')).toBeInTheDocument();
  });
});
