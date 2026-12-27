import { describe, expect, it } from "vitest";
import { assertProductionConfig, findProductionConfigProblems } from "../scripts/production-config.mjs";

const serviceAccount = JSON.stringify({ project_id: "p", client_email: "a@p.iam.gserviceaccount.com", private_key: "k" });
const valid = {
  SITE_URL: "https://shop.acme.dev",
  PUBLIC_APP_URL: "https://app.acme.dev",
  FIREBASE_SERVICE_ACCOUNT: serviceAccount,
  MAILGUN_API_KEY: "abc123",
  MAILGUN_DOMAIN: "mg.acme.dev",
};

describe("production config", () => {
  it("accepts a complete configuration and a site without integrations", () => {
    expect(findProductionConfigProblems(valid)).toEqual([]);
    expect(findProductionConfigProblems({ SITE_URL: valid.SITE_URL, PUBLIC_APP_URL: valid.PUBLIC_APP_URL })).toEqual([]);
  });

  it.each([undefined, "", "not a url", "http://shop.acme.dev", "http://localhost:4321", "https://yourdomain.example", "https://example.com", "https://127.0.0.1"])(
    "rejects SITE_URL %s",
    (SITE_URL) => {
      expect(findProductionConfigProblems({ ...valid, SITE_URL })).toEqual([
        "SITE_URL must be the public https:// address of the site.",
      ]);
    },
  );

  it.each([
    [{ MAILGUN_API_KEY: "key", MAILGUN_DOMAIN: "mg.acme.dev" }, "MAILGUN_API_KEY still has a placeholder value."],
    [{ MAILGUN_DOMAIN: "" }, "MAILGUN_DOMAIN is required when MAILGUN_API_KEY is set."],
    [{ MAILGUN_API_KEY: "" }, "MAILGUN_API_KEY is required when MAILGUN_DOMAIN is set."],
    [{ PUBLIC_APP_URL: "" }, "PUBLIC_APP_URL must be the public https:// address of the web app."],
    [{ PUBLIC_APP_URL: "http://localhost:5174" }, "PUBLIC_APP_URL must be the public https:// address of the web app."],
    [{ FIREBASE_SERVICE_ACCOUNT: "{" }, "FIREBASE_SERVICE_ACCOUNT must be the service account JSON with project_id, client_email and private_key."],
  ])("rejects %o", (overrides, problem) => {
    expect(findProductionConfigProblems({ ...valid, ...overrides })).toEqual([problem]);
  });

  it("reports every problem at once without printing values", () => {
    const load = () => assertProductionConfig({ SITE_URL: "", MAILGUN_API_KEY: "secret-value" });

    expect(load).toThrow(/SITE_URL[\s\S]*PUBLIC_APP_URL[\s\S]*MAILGUN_DOMAIN/);
    expect(load).not.toThrow(/secret-value/);
    expect(() => assertProductionConfig(valid)).not.toThrow();
  });
});
