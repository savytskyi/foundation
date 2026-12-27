// @vitest-environment node

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test, vi } from 'vitest';
import { AuthProvider, useAuth } from './AuthProvider';

vi.mock('../api/http', async () => {
  const actual = await vi.importActual<typeof import('../api/http')>('../api/http');
  return {
    ...actual,
    createJsonRequest: () => vi.fn(),
  };
});

vi.mock('../analytics/attribution', () => ({
  forgetAttribution: vi.fn(),
  getAttribution: () => undefined,
}));

vi.mock('../analytics/client', () => ({
  identifyUser: vi.fn(),
  mustReload: () => false,
  resetAnalytics: vi.fn(),
  startAnalytics: vi.fn(),
  trackLoginSuccess: vi.fn(),
}));

function Probe() {
  const auth = useAuth();
  return <span>{auth.user?.name ?? 'none'}</span>;
}

describe('AuthProvider SSR rendering', () => {
  test('renders without browser storage', () => {
    expect(renderToStaticMarkup(<AuthProvider><Probe /></AuthProvider>)).toContain('none');
  });
});
