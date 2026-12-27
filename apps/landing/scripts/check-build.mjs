// @ts-check
/**
 * Builds the site with test values and checks what would be deployed. Run with `npm run test:build`, which
 * checks it with and without optional configuration, or add `-- configured` or `-- minimal` for one of them.
 * Unit tests cannot see these problems: they only exist in the finished HTML and server files.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const SITE_URL = "https://www.build-check.dev";
const APP_URL = "https://app.build-check.dev";
const SECRETS = {
  FIREBASE_SERVICE_ACCOUNT: "canary-firebase-4f1c",
  MAILGUN_API_KEY: "canary-mailgun-4f1c",
};
const OPTIONAL = [
  "ALERTS_TO", "EMAIL_CAPTURE_TO", "GOOGLE_TAG_ID", "LINKEDIN_PARTNER_ID", "MAILGUN_DOMAIN", "META_PIXEL_ID",
  "POSTHOG_API_KEY", "SENTRY_AUTH_TOKEN", "SENTRY_DSN", "SENTRY_ORG", "SENTRY_PROJECT", "VERCEL_ENV",
];
const EXTERNAL_LINK_ORIGINS = new Set(
  (process.env.LANDING_EXTERNAL_LINK_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean),
);
/** @param {string} url */
const allowExternalLink = (url) => {
  if (/^(mailto:|tel:)/.test(url)) return true;
  try {
    const { protocol, origin } = new URL(url);
    return protocol === 'https:' && (
      origin === SITE_URL || origin === APP_URL || EXTERNAL_LINK_ORIGINS.has(origin)
    );
  } catch {
    return false;
  }
};
const OUTPUT = join(process.cwd(), ".vercel/output");
const STATIC = join(OUTPUT, "static");
const PAGES_WITHOUT_LINK = new Set(["/", "/404", "/thank-you"]);

/** @type {string[]} */
const problems = [];
/** @param {unknown} condition @param {string} message */
const expect = (condition, message) => {
  if (!condition) problems.push(message);
};

/** @param {string} directory @returns {string[]} */
const listFiles = (directory) =>
  readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !join(entry.parentPath, entry.name).includes("node_modules"))
    .map((entry) => join(entry.parentPath, entry.name));

/** @param {string} html @param {string} name */
const attributes = (html, name) => [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, "g"))].map((match) => (match[1] ?? "").replaceAll("&amp;", "&").replaceAll("&#38;", "&"));

/** @param {Record<string, string>} values */
const build = (values) => {
  rmSync(OUTPUT, { recursive: true, force: true });
  // Empty values also win over a local .env file, so the result does not depend on it.
  const empty = Object.fromEntries([...OPTIONAL, ...Object.keys(SECRETS)].map((name) => [name, ""]));
  const result = spawnSync("npx", ["astro", "build"], {
    encoding: "utf8",
    env: {
      ...process.env, NODE_ENV: "production", ...empty, SITE_URL, PUBLIC_APP_URL: APP_URL,
      LANDING_CATALOG_FILE: process.env.LANDING_CATALOG_FILE
        || fileURLToPath(new URL("../../api/src/scripts/demo-catalog.json", import.meta.url)),
      ...values,
    },
  });

  if (result.status !== 0) {
    throw new Error(`The build failed:\n${result.stdout}\n${result.stderr}`);
  }

  const files = listFiles(STATIC);
  return new Map(files.filter((file) => file.endsWith(".html")).map((file) => {
    const path = `/${relative(STATIC, file)}`.replace(/(\/index)?\.html$/, "") || "/";
    return [path, readFileSync(file, "utf8")];
  }));
};

/** @param {Map<string, string>} pages */
const checkPages = (pages) => {
  const linked = new Set();

  for (const [path, html] of pages) {
    expect(html.match(/<h1[\s>]/g)?.length === 1, `${path} must have exactly one h1.`);
    expect(/<title>[^<]+<\/title>/.test(html), `${path} has no title.`);
    expect(!/buy\.stripe\.com|\/api\/checkout|\/purchase-success/.test(html), `${path} still refers to a landing checkout.`);

    for (const [, attrs = "", code = ""] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
      try {
        if (attrs.includes("application/ld+json")) {
          JSON.parse(code);
        } else if (attrs.includes("module")) {
          new vm.SourceTextModule(code);
        } else {
          new vm.Script(code);
        }
      } catch (error) {
        problems.push(`${path} has a script that cannot be parsed: ${error}`);
      }
    }

    for (const url of [...attributes(html, "href"), ...attributes(html, "src")]) {
      if (url.startsWith("#")) {
        expect(url.length > 1 && html.includes(`id="${url.slice(1)}"`), `${path} links to the missing anchor ${url}.`);
      } else if (url.startsWith("/") && !url.startsWith("//")) {
        const target = url.replace(/[?#].*$/, "").replace(/(.)\/$/, "$1");
        linked.add(target);
        expect(pages.has(target) || existsSync(join(STATIC, target)), `${path} links to ${url}, which does not exist.`);
      } else {
        expect(
          allowExternalLink(url),
          `${path} links to an unexpected address: ${url}`,
        );
      }
    }
  }

  for (const [path, html] of pages) {
    const isPost = path.startsWith("/blog/");
    expect(html.includes('"@type":"BlogPosting"') === isPost, `${path} has the wrong structured data.`);
    expect(html.includes('"@type":"Organization"') === (path === "/" || isPost), `${path} has the wrong structured data.`);

    const image = html.match(/property="og:image" content="([^"]*)"/)?.[1] ?? "";
    expect(image.startsWith(SITE_URL) && existsSync(join(STATIC, image.slice(SITE_URL.length))), `${path} has no social image.`);
  }

  for (const path of pages.keys()) {
    expect(linked.has(path) || PAGES_WITHOUT_LINK.has(path), `No page links to ${path}.`);
  }
};

/** @param {Map<string, string>} pages */
const checkPricing = (pages) => {
  const { plans } = JSON.parse(readFileSync("src/content/pricing.json", "utf8"));
  const links = attributes(pages.get("/pricing") ?? "", "href");

  for (const { name, planId, productId } of plans) {
    if (planId || productId) {
      const href = `${APP_URL}/signup?${planId ? "plan" : "product"}=${planId ?? productId}`;
      expect(links.includes(href), `The plan ${name} does not link to ${href}.`);
    }
  }
};

const checkSecrets = () => {
  for (const file of [...listFiles(OUTPUT), ...listFiles("dist")]) {
    const content = readFileSync(file, "latin1");

    for (const [name, value] of Object.entries(SECRETS)) {
      expect(!content.includes(value), `${name} was written into ${relative(process.cwd(), file)}.`);
    }
  }
};

/**
 * Runs the server file that would be deployed.
 * @param {Record<string, string>} env
 * @param {Record<string, string>} data
 * @param {"contact" | "email-capture"} route
 */
const postLeadForm = async (env, data = { email: "not-an-address" }, route = "contact") => {
  const entry = pathToFileURL(join(OUTPUT, "_functions/entry.mjs")).href;
  const previous = { ...process.env };
  Object.assign(process.env, { FIREBASE_SERVICE_ACCOUNT: "", MAILGUN_API_KEY: "", MAILGUN_DOMAIN: "", SENTRY_DSN: "" }, env);

  try {
    const { default: server } = await import(entry);
    const response = await server.fetch(new Request(`${SITE_URL}/api/${route}`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Origin: SITE_URL,
        "x-forwarded-for": "203.0.113.1",
      },
      body: JSON.stringify(data),
    }));
    return response.status;
  } finally {
    process.env = previous;
  }
};

const checkLeadDelivery = async () => {
  /** @type {URLSearchParams[]} */
  const delivered = [];
  let rejectDelivery = false;
  const sink = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    if (rejectDelivery) {
      res.writeHead(503).end();
      return;
    }
    delivered.push(new URLSearchParams(body));
    res.writeHead(200).end();
  });
  await new Promise((resolve) => sink.listen(0, "127.0.0.1", () => resolve(undefined)));
  try {
    const address = sink.address();
    if (!address || typeof address === "string") throw new Error("Cannot start the synthetic mail destination.");
    const env = {
      MAILGUN_API_KEY: "synthetic",
      MAILGUN_DOMAIN: "mg.build-check.dev",
      MAILGUN_URL: `http://127.0.0.1:${address.port}`,
    };
    const contact = { email: "contact@example.com", name: "Synthetic Contact", message: "Synthetic contact message" };
    const capture = { email: "signup@example.com" };
    const now = Date.now();
    const browserAges = [
      ["fast autofill", now - 100],
      ["clock ahead", now + 5 * 60 * 1000],
      ["clock behind", now - 5 * 60 * 1000],
      ["retained tab", now - 25 * 60 * 60 * 1000],
    ];
    for (const [scenario, timestamp] of browserAges) {
      const before = delivered.length;
      const startedAt = String(timestamp);
      expect(await postLeadForm(env, { ...contact, startedAt }) === 200, `Contact failed with ${scenario}.`);
      expect(await postLeadForm(env, { ...capture, startedAt }, "email-capture") === 200, `Email capture failed with ${scenario}.`);
      expect(delivered.length === before + 2, `Both leads must reach the destination with ${scenario}.`);
      expect(delivered[before]?.get("text")?.includes(contact.message), "The contact message changed before delivery.");
      expect(delivered[before + 1]?.get("text")?.includes(capture.email), "The captured email changed before delivery.");
    }
    const before = delivered.length;
    expect(await postLeadForm(env, { ...contact, company: "automation" }) === 200, "The honeypot response changed.");
    expect(delivered.length === before, "A honeypot submission reached the destination.");
    rejectDelivery = true;
    expect(await postLeadForm(env, contact) === 500, "A failed mail delivery must be reported to the visitor.");
    expect(delivered.length === before, "The failed send must not count as a delivered lead.");
    rejectDelivery = false;
    expect(await postLeadForm(env, contact) === 200, "The visitor could not retry the same form.");
    expect(delivered.length === before + 1, "The retried lead did not reach the destination.");
  } finally {
    await new Promise((resolve) => sink.close(resolve));
  }
};

const checkConfigured = async () => {
  const configured = build({
    ...SECRETS,
    MAILGUN_DOMAIN: "mg.build-check.dev",
    POSTHOG_API_KEY: "phc_check",
    GOOGLE_TAG_ID: "G-CHECK",
    META_PIXEL_ID: "1234567",
    LINKEDIN_PARTNER_ID: "7654321",
    SENTRY_DSN: "https://key@sentry.build-check.dev/1",
  });
  checkPages(configured);
  checkPricing(configured);
  checkSecrets();
  expect(configured.get("/")?.includes("data-consent-banner"), "The consent banner is missing.");
  expect(configured.get("/contact")?.includes('action="/api/contact"'), "The contact form is missing.");
  for (const [path, html] of configured) {
    expect(
      !/<(script|link|img|iframe)[^>]+(src|href)="https?:\/\/(?!www\.build-check\.dev)/.test(html),
      `${path} loads something from another server before the visitor agrees.`,
    );
  }
  expect(await postLeadForm({ MAILGUN_API_KEY: "x", MAILGUN_DOMAIN: "mg.build-check.dev" }) === 400, "The server does not read variables at runtime.");
  expect(await postLeadForm({}) === 404, "The contact endpoint must be off without a destination.");
  await checkLeadDelivery();
};

const checkMinimal = () => {
  const minimal = build({});
  checkPages(minimal);
  checkPricing(minimal);
  expect(!minimal.get("/")?.includes("data-consent-banner"), "The consent banner is shown without optional tools.");
  for (const [path, html] of minimal) {
    // The thank-you page only looks for an event to report.
    expect(path === "/thank-you" || !/<script[^>]+src=/.test(html), `${path} loads a script, although no optional tool is configured.`);
  }
  expect(!minimal.get("/contact")?.includes("<form"), "The contact form is shown without a destination.");
  for (const path of ["/purchase-success", "/reports"]) {
    expect(!minimal.has(path), `${path} must not exist.`);
  }
};

const variant = process.argv[2];

if (variant !== "minimal") {
  await checkConfigured();
}

if (variant !== "configured") {
  checkMinimal();
}

if (problems.length > 0) {
  console.error(problems.map((problem) => `- ${problem}`).join("\n"));
  process.exit(1);
}

console.log(`Build check passed: ${variant ?? "configured and minimal"}.`);
