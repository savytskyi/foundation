module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.test.ts'],
  // Needs a database: npm run test:integration
  testPathIgnorePatterns: ['/node_modules/', '/__tests__/integration/'],
  transform: {
    '^.+\\.ts$': 'ts-jest',
  },
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/__tests__/**',
    '!src/generated/**',
    '!src/**/*.d.ts',
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
  // Unit tests only. Billing and auth rules are also covered by the integration tests.
  coverageThreshold: {
    global: {
      branches: 85,
      functions: 87,
      lines: 90,
      statements: 90,
    },
  },
  moduleNameMapper: {
    '^livekit-server-sdk$': '<rootDir>/src/__tests__/mocks/livekit-server-sdk.ts',
  },
  setupFiles: ['<rootDir>/src/__tests__/setupEnv.ts'],
  setupFilesAfterEnv: ['<rootDir>/src/__tests__/setup.ts'],
  testTimeout: 30000,
  verbose: true,
  watchman: false,
};
