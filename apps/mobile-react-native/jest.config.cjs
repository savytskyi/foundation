module.exports = {
  watchman: false,
  moduleNameMapper: {
    "^react$": require.resolve("react"),
    "^react/package\\.json$": require.resolve("react/package.json"),
    "^react-test-renderer/package\\.json$":
      require.resolve("react-test-renderer/package.json"),
    "^react/jsx-runtime$": require.resolve("react/jsx-runtime"),
    "^react/jsx-dev-runtime$": require.resolve("react/jsx-dev-runtime"),
    "^react-test-renderer$": require.resolve("react-test-renderer"),
  },
  preset: "jest-expo",
  testMatch: [
    "<rootDir>/test/**/*.test.tsx",
    "<rootDir>/test/{client,links,contracts}.test.ts",
  ],
  collectCoverageFrom: ["index.ts", "src/**/*.{ts,tsx}"],
  coverageDirectory: "<rootDir>/coverage/components",
  coverageReporters: ["text-summary", "json-summary", "html"],
  coverageThreshold: {
    global: { statements: 90, branches: 85, functions: 87, lines: 90 },
  },
  transformIgnorePatterns: [
    "node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|react-navigation|@react-navigation/.*|@sentry/react-native|react-native-svg))",
  ],
};
