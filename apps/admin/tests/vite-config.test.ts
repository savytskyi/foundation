import type { UserConfig } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  reactPlugin: vi.fn(() => ({ name: 'mock-react' })),
  sentryVitePlugin: vi.fn(() => ({ name: 'mock-sentry' })),
}));

vi.mock('@vitejs/plugin-react', () => ({ default: mocks.reactPlugin }));
vi.mock('@sentry/vite-plugin', () => ({ sentryVitePlugin: mocks.sentryVitePlugin }));
vi.mock('vite', () => ({
  defineConfig: (config: unknown) => config,
  loadEnv: () => ({
    KEEP_SOURCEMAPS: process.env.KEEP_SOURCEMAPS ?? '',
    SENTRY_AUTH_TOKEN: process.env.SENTRY_AUTH_TOKEN ?? '',
    SENTRY_ORG: process.env.SENTRY_ORG ?? '',
    SENTRY_PROJECT: process.env.SENTRY_PROJECT ?? '',
    VITE_API_BASE_URL: process.env.VITE_API_BASE_URL ?? '',
  }),
}));

const envKeys = ['SENTRY_AUTH_TOKEN', 'SENTRY_ORG', 'SENTRY_PROJECT', 'KEEP_SOURCEMAPS'];
const sentryEnv = {
  SENTRY_AUTH_TOKEN: ' token ',
  SENTRY_ORG: ' org ',
  SENTRY_PROJECT: ' project ',
};

async function resolveConfig(env: Record<string, string> = {}, command: 'build' | 'serve' = 'build') {
  vi.resetModules();
  vi.clearAllMocks();

  for (const key of envKeys) {
    vi.stubEnv(key, env[key] ?? '');
  }
  vi.stubEnv('VITE_API_BASE_URL', env.VITE_API_BASE_URL ?? 'https://api.example.com');

  const { default: configExport } = await import('../vite.config.ts');
  return configExport({ command, mode: 'production' }) as UserConfig;
}

describe('vite config sourcemaps', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('does not generate public sourcemaps when Sentry upload is not configured', async () => {
    const config = await resolveConfig();

    expect(config.build?.sourcemap).toBe(false);
    expect(mocks.sentryVitePlugin).not.toHaveBeenCalled();
  });

  it('requires every Sentry upload setting before generating hidden sourcemaps', async () => {
    const config = await resolveConfig({
      SENTRY_AUTH_TOKEN: 'token',
      SENTRY_ORG: 'org',
      SENTRY_PROJECT: '   ',
    });

    expect(config.build?.sourcemap).toBe(false);
    expect(mocks.sentryVitePlugin).not.toHaveBeenCalled();
  });

  it('generates hidden sourcemaps and deletes them after Sentry upload', async () => {
    const config = await resolveConfig(sentryEnv);

    expect(config.build?.sourcemap).toBe('hidden');
    expect(mocks.sentryVitePlugin).toHaveBeenCalledWith(
      expect.objectContaining({
        authToken: 'token',
        org: 'org',
        project: 'project',
        sourcemaps: {
          assets: './dist/assets/**',
          filesToDeleteAfterUpload: ['./dist/**/*.map'],
        },
      }),
    );
  });

  it('keeps sourcemaps only when explicitly requested', async () => {
    const config = await resolveConfig({ ...sentryEnv, KEEP_SOURCEMAPS: 'true' });

    expect(config.build?.sourcemap).toBe(true);
    expect(mocks.sentryVitePlugin).toHaveBeenCalledWith(
      expect.objectContaining({
        sourcemaps: {
          assets: './dist/assets/**',
        },
      }),
    );
  });

  it('can keep sourcemaps for non-Sentry tooling without enabling Sentry upload', async () => {
    const config = await resolveConfig({ KEEP_SOURCEMAPS: ' TRUE ' });

    expect(config.build?.sourcemap).toBe(true);
    expect(mocks.sentryVitePlugin).not.toHaveBeenCalled();
  });
});

describe('vite config API address', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(['', '   ', '/api', 'api.example.com', 'https://'])('refuses to build with VITE_API_BASE_URL=%j', async (value) => {
    await expect(resolveConfig({ VITE_API_BASE_URL: value })).rejects.toThrow('VITE_API_BASE_URL must be set');
  });

  it('defaults the dev proxy to the local backend', async () => {
    const config = await resolveConfig({ VITE_API_BASE_URL: '' }, 'serve');

    expect(config.server?.port).toBe(5173);
    expect(config.server?.proxy).toEqual({ '/api': { target: 'http://localhost:3000', changeOrigin: true } });
  });
});
