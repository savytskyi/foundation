// @vitest-environment node

import { beforeEach, describe, expect, test, vi } from 'vitest';

const { appEnvMock, initMock } = vi.hoisted(() => ({
  appEnvMock: {
    sentryDsn: 'https://dsn.example.com/123',
  },
  initMock: vi.fn(),
}));

vi.mock('./config/env', () => ({
  appEnv: appEnvMock,
}));

vi.mock('@sentry/react', () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
  init: (...args: unknown[]) => initMock(...args),
  setContext: vi.fn(),
  setTag: vi.fn(),
  setUser: vi.fn(),
  withScope: vi.fn(),
}));

describe('sentry helpers outside the browser', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  test('does not initialize Sentry without a window global', async () => {
    const { initializeSentry } = await import('./sentry');

    initializeSentry();

    expect(initMock).not.toHaveBeenCalled();
  });
});
