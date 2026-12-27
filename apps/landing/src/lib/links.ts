import siteJson from "../content/site.json";
import { readEnv } from "./env";

/** Same rule as the web app: see "Links" in SETUP.md. */
export const CATALOG_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

const LEGAL_PAGES = ["privacy", "terms", "dataDeletion"] as const;
const DIRECT_HREF_PATTERN = /^(\/(?!\/)|#|https?:\/\/[^/]|mailto:[^@\s]+@|tel:\+?\d)/;

export const getAppUrl = (): string => {
  const value = readEnv("PUBLIC_APP_URL") ?? siteJson.app.url;
  const url = URL.canParse(value) ? new URL(value) : undefined;

  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.search || url.hash) {
    throw new Error("PUBLIC_APP_URL must be the http(s) address of the web app, without a query or fragment.");
  }

  return url.href.replace(/\/+$/, "");
};

export const getLoginUrl = (): string => `${getAppUrl()}${siteJson.app.loginPath}`;

/**
 * Registration link, optionally with a selected plan or product. It only passes a catalogue id. The
 * web app and the backend decide what the id means, what it costs and who gets access.
 */
export const getSignupUrl = (selection: { planId?: string; productId?: string } = {}): string => {
  const url = new URL(`${getAppUrl()}${siteJson.app.signupPath}`);
  const [name, id] = selection.planId ? ["plan", selection.planId] : ["product", selection.productId];

  if (id) {
    if (!CATALOG_ID_PATTERN.test(id)) {
      throw new Error(`"${id}" is not a valid catalogue id.`);
    }

    url.searchParams.set(name, id);
  }

  return url.href;
};

/**
 * Turns a link from the content files into a URL. Besides ordinary links it accepts `app:signup`,
 * `app:login`, `legal:privacy`, `legal:terms` and `legal:dataDeletion`, so those addresses are set once.
 * Returns undefined for anything else, including `javascript:` links.
 */
export const resolveHref = (href: string): string | undefined => {
  if (href === "app:signup") {
    return getSignupUrl();
  }

  if (href === "app:login") {
    return getLoginUrl();
  }

  const legalPage = LEGAL_PAGES.find((page) => href === `legal:${page}`);
  const target = legalPage ? siteJson.legal[legalPage] : href;
  return DIRECT_HREF_PATTERN.test(target) ? target : undefined;
};
