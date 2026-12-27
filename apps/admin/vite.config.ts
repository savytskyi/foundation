import { defineConfig, loadEnv, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';
import { sentryVitePlugin } from '@sentry/vite-plugin';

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

// Hosts of the built app should send the same headers, see README.md.
function getSecurityHeaders(connectSources: string[]) {
  return {
    'Content-Security-Policy': [
      "default-src 'none'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data:",
      `connect-src ${["'self'", ...connectSources].join(' ')}`,
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  };
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  if (command === 'build') {
    requireApiBaseUrl(env.VITE_API_BASE_URL);
  }

  const sentryAuthToken = env.SENTRY_AUTH_TOKEN?.trim() ?? '';
  const sentryOrg = env.SENTRY_ORG?.trim() ?? '';
  const sentryProject = env.SENTRY_PROJECT?.trim() ?? '';
  const sentryUploadEnabled = Boolean(sentryAuthToken && sentryOrg && sentryProject);
  const keepSourcemaps = env.KEEP_SOURCEMAPS?.trim().toLowerCase() === 'true';
  const plugins: PluginOption[] = [react()];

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
    plugins,
    build: {
      sourcemap: keepSourcemaps ? true : sentryUploadEnabled ? 'hidden' : false,
    },
    preview: {
      headers: getSecurityHeaders(
        [env.VITE_API_BASE_URL, env.VITE_SENTRY_DSN].filter((url) => url?.trim()).map((url) => new URL(url.trim()).origin),
      ),
    },
    server: {
      port: 5173,
      // The backend allows this exact origin, so fail instead of moving to another port.
      strictPort: true,
      proxy: {
        '/api': {
          target: env.VITE_API_BASE_URL?.trim() || 'http://localhost:3000',
          changeOrigin: true,
        },
      },
    },
  };
});
