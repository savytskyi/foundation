import { afterEach, describe, expect, it, vi } from "vitest";
import siteJson from "../src/content/site.json";

const mocks = vi.hoisted(() => ({
  mdx: vi.fn(() => ({ name: "mock-mdx" })),
  sentryVitePlugin: vi.fn(() => ({ name: "mock-sentry" })),
  sitemap: vi.fn(() => ({ name: "mock-sitemap" })),
  tailwindcss: vi.fn(() => ({ name: "mock-tailwind" })),
  vercel: vi.fn(() => ({ name: "mock-vercel" })),
}));

vi.mock("@astrojs/mdx", () => ({ default: mocks.mdx }));
vi.mock("@astrojs/sitemap", () => ({ default: mocks.sitemap }));
vi.mock("@astrojs/vercel", () => ({ default: mocks.vercel }));
vi.mock("@sentry/vite-plugin", () => ({ sentryVitePlugin: mocks.sentryVitePlugin }));
vi.mock("@tailwindcss/vite", () => ({ default: mocks.tailwindcss }));
vi.mock("astro/config", () => ({ defineConfig: (config: unknown) => config }));

const envKeys = ["SITE_URL", "PUBLIC_APP_URL", "VERCEL_ENV", "SENTRY_AUTH_TOKEN", "SENTRY_ORG", "SENTRY_PROJECT", "KEEP_SOURCEMAPS"];
const sentryEnv = {
  SENTRY_AUTH_TOKEN: " token ",
  SENTRY_ORG: " org ",
  SENTRY_PROJECT: " project ",
};

async function loadConfig(env: Record<string, string> = {}) {
  vi.resetModules();
  vi.clearAllMocks();

  for (const key of envKeys) {
    vi.stubEnv(key, env[key] ?? "");
  }

  const { default: config } = await import("../astro.config.mjs");
  return config as {
    site: string;
    vite: {
      build: { sourcemap: boolean | "hidden" };
      plugins: unknown[];
    };
  };
}

describe("astro config site address", () => {
  it("falls back to the address in site.json, like the canonical links", async () => {
    expect((await loadConfig()).site).toBe(siteJson.url);
    expect((await loadConfig({ SITE_URL: "https://www.acme.dev" })).site).toBe("https://www.acme.dev");
  });
});

describe("astro config sourcemaps", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("does not generate public sourcemaps when Sentry upload is not configured", async () => {
    const config = await loadConfig();

    expect(config.vite.build.sourcemap).toBe(false);
    expect(mocks.sentryVitePlugin).not.toHaveBeenCalled();
  });

  it("requires every Sentry upload setting before generating hidden sourcemaps", async () => {
    const config = await loadConfig({
      SENTRY_AUTH_TOKEN: "token",
      SENTRY_ORG: "org",
      SENTRY_PROJECT: "   ",
    });

    expect(config.vite.build.sourcemap).toBe(false);
    expect(mocks.sentryVitePlugin).not.toHaveBeenCalled();
  });

  it("generates hidden sourcemaps and deletes them after Sentry upload", async () => {
    const config = await loadConfig(sentryEnv);

    expect(config.vite.build.sourcemap).toBe("hidden");
    expect(mocks.sentryVitePlugin).toHaveBeenCalledWith(
      expect.objectContaining({
        authToken: "token",
        org: "org",
        project: "project",
        sourcemaps: {
          assets: ["./dist/client/**/*", "./dist/server/**/*"],
          filesToDeleteAfterUpload: ["./dist/**/*.map"],
        },
      }),
    );
  });

  it("keeps sourcemaps only when explicitly requested", async () => {
    const config = await loadConfig({ ...sentryEnv, KEEP_SOURCEMAPS: "true" });

    expect(config.vite.build.sourcemap).toBe(true);
    expect(mocks.sentryVitePlugin).toHaveBeenCalledWith(
      expect.objectContaining({
        sourcemaps: {
          assets: ["./dist/client/**/*", "./dist/server/**/*"],
        },
      }),
    );
  });

  it("can keep sourcemaps for non-Sentry tooling without enabling Sentry upload", async () => {
    const config = await loadConfig({ KEEP_SOURCEMAPS: " TRUE " });

    expect(config.vite.build.sourcemap).toBe(true);
    expect(mocks.sentryVitePlugin).not.toHaveBeenCalled();
  });
});

describe("astro config production check", () => {
  it("fails a Vercel production build without a real SITE_URL", async () => {
    await expect(loadConfig({ VERCEL_ENV: "production" })).rejects.toThrow("SITE_URL");
    await expect(loadConfig({ VERCEL_ENV: "production", SITE_URL: "https://yourdomain.example" })).rejects.toThrow("SITE_URL");
  });

  it("accepts a configured production build and does not check previews", async () => {
    expect((await loadConfig({ VERCEL_ENV: "production", SITE_URL: "https://shop.acme.dev", PUBLIC_APP_URL: "https://app.acme.dev" })).site).toBe("https://shop.acme.dev");
    expect((await loadConfig({ VERCEL_ENV: "preview" })).site).toBe("https://yourdomain.example");
  });
});
