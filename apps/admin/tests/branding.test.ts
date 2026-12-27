import { afterEach, beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllEnvs());

it.each([
  ['Acme Back Office', 'Acme Back Office'],
  ['  ', 'Template Admin'],
])('names the panel from VITE_APP_NAME %j', async (value, expected) => {
  vi.stubEnv('VITE_APP_NAME', value);
  expect((await import('../src/branding')).APP_NAME).toBe(expected);
});
