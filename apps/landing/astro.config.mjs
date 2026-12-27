// @ts-check
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";
import vercel from "@astrojs/vercel";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import { loadEnv } from "vite";
import { assertProductionConfig } from "./scripts/production-config.mjs";
import site from "./src/content/site.json" with { type: "json" };

// Astro does not load .env files before this config runs. Variables of the shell still win.
const env = loadEnv(process.env.NODE_ENV ?? "production", process.cwd(), "");

if (env.VERCEL_ENV === "production") {
  assertProductionConfig(env);
}

const siteUrl = env.SITE_URL?.trim() || site.url;
const excludedSitemapPaths = new Set(["/404", "/thank-you"]);
const sentryAuthToken = env.SENTRY_AUTH_TOKEN?.trim() ?? "";
const sentryOrg = env.SENTRY_ORG?.trim() ?? "";
const sentryProject = env.SENTRY_PROJECT?.trim() ?? "";
const sentryUploadEnabled = Boolean(sentryAuthToken && sentryOrg && sentryProject);
const keepSourcemaps = env.KEEP_SOURCEMAPS?.trim().toLowerCase() === "true";
const vitePlugins = [tailwindcss()];

if (sentryUploadEnabled) {
  vitePlugins.push(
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
        assets: ["./dist/client/**/*", "./dist/server/**/*"],
        ...(keepSourcemaps ? {} : { filesToDeleteAfterUpload: ["./dist/**/*.map"] }),
      },
      telemetry: false,
    }),
  );
}

/** @param {string} page */
const normalizePathname = (page) => {
  const pathname = new URL(page).pathname.replace(/\/$/, "");
  return pathname || "/";
};

export default defineConfig({
  site: siteUrl,
  adapter: vercel(),
  trailingSlash: "never",
  integrations: [
    {
      name: "verify-release-pricing",
      hooks: {
        "astro:build:start": () => {
          execFileSync(process.execPath, [fileURLToPath(new URL("./scripts/check-pricing.mjs", import.meta.url)), "--production"], {
            env: { ...process.env, LANDING_CATALOG_FILE: env.LANDING_CATALOG_FILE },
            stdio: "inherit",
          });
        },
      },
    },
    mdx(),
    sitemap({
      filter: (page) => !excludedSitemapPaths.has(normalizePathname(page)),
    }),
  ],
  vite: {
    plugins: vitePlugins,
    build: {
      sourcemap: keepSourcemaps ? true : sentryUploadEnabled ? "hidden" : false,
    },
  },
  markdown: {
    shikiConfig: {
      theme: "github-dark",
    },
  },
});
