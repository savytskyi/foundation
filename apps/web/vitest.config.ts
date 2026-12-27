import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // A developer's .env must not change the tests, or give them real keys.
  envDir: false,
  test: {
    environment: 'jsdom',
    // Keep coverage collection within the memory budget of small CI runners.
    maxWorkers: 2,
    include: ['src/**/*.test.{ts,tsx}', 'vite.config.test.ts', 'appLinks.test.ts'],
    testTimeout: 20_000,
    setupFiles: ['./src/test/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary'],
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      exclude: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'src/test/**', 'src/vite-env.d.ts'],
      thresholds: {
        lines: 100,
        functions: 100,
        statements: 100,
        branches: 100,
      },
    },
  },
});
