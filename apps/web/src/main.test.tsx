import React, { type ReactElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const {
  appEnvMock,
  createRootMock,
  initializeAnalyticsMock,
  initializeSentryMock,
  preloadPageMock,
  renderMock,
} = vi.hoisted(() => ({
  appEnvMock: { appName: 'My SaaS' },
  createRootMock: vi.fn(),
  initializeAnalyticsMock: vi.fn(),
  initializeSentryMock: vi.fn(),
  preloadPageMock: vi.fn(),
  renderMock: vi.fn(),
}));

vi.mock('react-dom/client', () => ({
  default: {
    createRoot: (...args: unknown[]) => createRootMock(...args),
  },
}));

vi.mock('react-router-dom', () => ({
  BrowserRouter: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('@sentry/react', () => ({
  ErrorBoundary: ({ children }: { fallback: ReactNode; children: ReactNode }) => children,
}));

vi.mock('./analytics/client', () => ({
  initializeAnalytics: () => initializeAnalyticsMock(),
}));

vi.mock('./app/App', () => ({
  App: () => null,
}));

vi.mock('./app/pages', () => ({
  preloadPage: (...args: unknown[]) => preloadPageMock(...args),
}));

vi.mock('./session/AuthProvider', () => ({
  AuthProvider: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('./config/env', () => ({
  appEnv: appEnvMock,
}));

vi.mock('./sentry', () => ({
  initializeSentry: () => initializeSentryMock(),
  SentryRouteTracker: () => null,
}));

async function importEntrypoint() {
  vi.resetModules();
  await import('./main');
}

describe('main app entrypoint', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '<div id="root"></div>';
    createRootMock.mockReturnValue({ render: renderMock });
  });

  test('initializes integrations and renders the React app into the root element', async () => {
    await importEntrypoint();

    expect(document.title).toBe('My SaaS');
    expect(preloadPageMock).toHaveBeenCalledWith(window.location.pathname);
    expect(initializeSentryMock).toHaveBeenCalledOnce();
    expect(initializeAnalyticsMock).toHaveBeenCalledOnce();
    expect(createRootMock).toHaveBeenCalledWith(document.getElementById('root'));
    expect(renderMock).toHaveBeenCalledOnce();

    const tree = renderMock.mock.calls[0][0] as ReactElement;
    expect(tree.type).toBe(React.StrictMode);
  });
});
