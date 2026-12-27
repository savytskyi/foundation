import { describe, expect, it, vi } from "vitest";
import { getAppUrl, getLoginUrl, getSignupUrl, resolveHref } from "../../src/lib/links";

describe("application links", () => {
  it("uses PUBLIC_APP_URL, also below a path", () => {
    vi.stubEnv("PUBLIC_APP_URL", "https://app.acme.dev/");
    expect(getLoginUrl()).toBe("https://app.acme.dev/login");
    expect(getSignupUrl()).toBe("https://app.acme.dev/signup");

    vi.stubEnv("PUBLIC_APP_URL", "https://acme.dev/app");
    expect(getSignupUrl({ planId: "sub.monthly" })).toBe("https://acme.dev/app/signup?plan=sub.monthly");
  });

  it("falls back to the placeholder in site.json, never to somebody's server", () => {
    vi.stubEnv("PUBLIC_APP_URL", "");
    expect(getAppUrl()).toBe("https://app.yourdomain.example");
  });

  it.each(["app.acme.dev", "javascript:alert(1)", "ftp://acme.dev", "https://acme.dev/?a=1", "https://acme.dev/#a", "https://user:pass@acme.dev"])(
    "refuses PUBLIC_APP_URL %s",
    (value) => {
      vi.stubEnv("PUBLIC_APP_URL", value);
      expect(() => getAppUrl()).toThrow("PUBLIC_APP_URL");
    },
  );

  it("passes the selected plan or product by its catalogue id only", () => {
    vi.stubEnv("PUBLIC_APP_URL", "https://app.acme.dev");
    expect(getSignupUrl({ planId: "sub.annual" })).toBe("https://app.acme.dev/signup?plan=sub.annual");
    expect(getSignupUrl({ productId: "premium_package" })).toBe("https://app.acme.dev/signup?product=premium_package");
  });

  it.each(["a b", "x&plan=y", "../admin", "", "x".repeat(65)].filter(Boolean))("refuses the catalogue id %s", (planId) => {
    expect(() => getSignupUrl({ planId })).toThrow("catalogue id");
  });

  it("resolves named and ordinary links, and refuses unsafe ones", () => {
    vi.stubEnv("PUBLIC_APP_URL", "https://app.acme.dev");
    expect(resolveHref("app:signup")).toBe("https://app.acme.dev/signup");
    expect(resolveHref("app:login")).toBe("https://app.acme.dev/login");
    expect(resolveHref("legal:terms")).toBe("/terms-of-service");
    expect(resolveHref("/pricing")).toBe("/pricing");
    expect(resolveHref("mailto:a@acme.dev")).toBe("mailto:a@acme.dev");

    for (const href of ["javascript:alert(1)", "//evil.dev", "app:admin", "pricing", "data:text/html,x"]) {
      expect(resolveHref(href), href).toBeUndefined();
    }
  });
});
