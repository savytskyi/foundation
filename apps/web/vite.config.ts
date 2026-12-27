import { defineConfig, loadEnv, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import { createAppLinkFiles } from './appLinks';

// A production bundle has the API address baked in, so a missing value must stop
// the build instead of shipping an app that calls the wrong host.
function requireApiBaseUrl(value: string | undefined) {
  const apiBaseUrl = value?.trim() ?? '';

  if (!/^https?:\/\/[^/\s]+/.test(apiBaseUrl)) {
    throw new Error(
      'VITE_API_BASE_URL must be set to the absolute URL of the API (for example https://api.example.com) to build.',
    );
  }
}

function appLinksPlugin(env: Record<string, string>): PluginOption {
  const files = createAppLinkFiles(env);
  return {
    name: 'app-links',
    apply: 'build',
    generateBundle() {
      for (const file of files) this.emitFile({ type: 'asset', ...file });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  // The browser tests build the app too. A developer's .env must not change them, or give them real keys.
  const envDir = process.env.SKIP_ENV_FILES === 'true' ? false : process.cwd();
  const env = loadEnv(mode, envDir, '');

  if (command === 'build') {
    requireApiBaseUrl(env.VITE_API_BASE_URL);
  }

  const sentryAuthToken = env.SENTRY_AUTH_TOKEN?.trim() ?? '';
  const sentryOrg = env.SENTRY_ORG?.trim() ?? '';
  const sentryProject = env.SENTRY_PROJECT?.trim() ?? '';
  const sentryUploadEnabled = Boolean(sentryAuthToken && sentryOrg && sentryProject);
  const keepSourcemaps = env.KEEP_SOURCEMAPS?.trim().toLowerCase() === 'true';
  const plugins: PluginOption[] = [react(), appLinksPlugin(env)];

  if (sentryUploadEnabled) {
    plugins.push(
      sentryVitePlugin({
        authToken: sentryAuthToken,
        org: sentryOrg,
        project: sentryProject,
        release: {
          inject: false,
          create: false,
          finalize: false,
          setCommits: false,
          deploy: false,
        },
        sourcemaps: {
          assets: './dist/assets/**',
          ...(keepSourcemaps ? {} : { filesToDeleteAfterUpload: ['./dist/**/*.map'] }),
        },
        telemetry: false,
      }),
    );
  }

  return {
    envDir,
    plugins,
    build: {
      sourcemap: keepSourcemaps ? true : sentryUploadEnabled ? 'hidden' : false,
    },
    server: {
      port: 5174,
      proxy: {
        '/api': {
          target: env.VITE_API_BASE_URL?.trim() || 'http://localhost:3000',
          changeOrigin: true,
        },
      },
    },
  };
});
