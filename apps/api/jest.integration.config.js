// Real PostgreSQL and the real Express app. Only external providers are simulated.
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src/__tests__/integration'],
  testMatch: ['**/*.integration.test.ts'],
  transform: { '^.+\\.ts$': ['ts-jest', { diagnostics: false, isolatedModules: true }] },
  globalSetup: '<rootDir>/src/__tests__/integration/globalSetup.ts',
  setupFiles: ['<rootDir>/src/__tests__/integration/env.ts'],
  testTimeout: 60000,
  maxWorkers: 4,
  watchman: false,
};
