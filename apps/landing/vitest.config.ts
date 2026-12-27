import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Provided by Astro in the real build.
    alias: { "astro:env/server": new URL("./tests/stubs/astro-env-server.ts", import.meta.url).pathname },
  },
  test: {
    // The first test of a file also loads its modules, which takes seconds on a busy machine.
    testTimeout: 30_000,
    setupFiles: ["./tests/setup.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json-summary"],
      include: [
        "src/**/*.ts",
      ],
      exclude: [
        "src/env.d.ts",
      ],
      thresholds: {
        branches: 100,
        lines: 100,
        functions: 100,
        statements: 100,
      },
    },
  },
});
