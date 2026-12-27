// @ts-check

/** @typedef {Record<string, string | undefined>} Env */

const SECRET_NAMES = [
  "MAILGUN_API_KEY",
  "POSTHOG_API_KEY",
  "SENTRY_AUTH_TOKEN",
];

const PLACEHOLDER = /^(key|secret|password|admin|test|todo|x+|\.+|<.*>)$|change[-_ ]?me|your[-_ ]|replace[-_ ]|placeholder|example/i;

/** @param {string} value */
const isPublicHttpsUrl = (value) => {
  if (!URL.canParse(value)) {
    return false;
  }

  const { protocol, hostname } = new URL(value);
  return protocol === "https:" && hostname.includes(".") && !/^[\d.]+$|(^|\.)example(\.(com|net|org))?$/.test(hostname);
};

/** @param {string} value */
const isServiceAccount = (value) => {
  try {
    const account = JSON.parse(value);
    return Boolean(
      (account.project_id ?? account.projectId) &&
      (account.client_email ?? account.clientEmail) &&
      (account.private_key ?? account.privateKey),
    );
  } catch {
    return false;
  }
};

/**
 * Lists configuration problems that make a production deployment unsafe or broken. Integrations are
 * optional, so an unset one is fine; a half-configured one is not. Messages never contain values.
 *
 * @param {Env} env
 * @returns {string[]}
 */
export const findProductionConfigProblems = (env) => {
  /** @type {string[]} */
  const problems = [];
  /** @param {string} name */
  const get = (name) => env[name]?.trim() ?? "";
  /** @param {string} name @param {string[]} required */
  const requireWith = (name, ...required) => {
    for (const other of required) {
      if (get(name) && !get(other)) {
        problems.push(`${other} is required when ${name} is set.`);
      }
    }
  };

  if (!isPublicHttpsUrl(get("SITE_URL"))) {
    problems.push("SITE_URL must be the public https:// address of the site.");
  }

  if (!isPublicHttpsUrl(get("PUBLIC_APP_URL"))) {
    problems.push("PUBLIC_APP_URL must be the public https:// address of the web app.");
  }

  for (const name of SECRET_NAMES) {
    if (PLACEHOLDER.test(get(name))) {
      problems.push(`${name} still has a placeholder value.`);
    }
  }

  if (get("FIREBASE_SERVICE_ACCOUNT") && !isServiceAccount(get("FIREBASE_SERVICE_ACCOUNT"))) {
    problems.push("FIREBASE_SERVICE_ACCOUNT must be the service account JSON with project_id, client_email and private_key.");
  }

  requireWith("MAILGUN_API_KEY", "MAILGUN_DOMAIN");
  requireWith("MAILGUN_DOMAIN", "MAILGUN_API_KEY");

  return problems;
};

/** @param {Env} env */
export const assertProductionConfig = (env) => {
  const problems = findProductionConfigProblems(env);

  if (problems.length > 0) {
    throw new Error(`Production configuration is not valid:\n${problems.map((problem) => `- ${problem}`).join("\n")}`);
  }
};
