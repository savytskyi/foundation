import { describe, expect, it, vi } from "vitest";

const importModule = async () => {
  vi.resetModules();
  return import("../../src/lib/formProtection");
};

describe("form protection", () => {
  it("allows same-host origins and trusted fetch-site requests", async () => {
    const { isAllowedFormOrigin } = await importModule();

    expect(
      isAllowedFormOrigin(
        new Request("https://template.test/api/contact", {
          headers: { Origin: "https://template.test" },
        }),
      ),
    ).toBe(true);

    expect(
      isAllowedFormOrigin(
        new Request("https://template.test/api/contact", {
          headers: { "sec-fetch-site": "same-site" },
        }),
      ),
    ).toBe(true);
  });

  it("rejects cross-host origins and referers", async () => {
    const { isAllowedFormOrigin } = await importModule();

    expect(
      isAllowedFormOrigin(
        new Request("https://template.test/api/contact", {
          headers: { Origin: "https://evil.example" },
        }),
      ),
    ).toBe(false);

    expect(
      isAllowedFormOrigin(
        new Request("https://template.test/api/contact", {
          headers: { Origin: "://bad-url" },
        }),
      ),
    ).toBe(false);

    expect(
      isAllowedFormOrigin(
        new Request("https://template.test/api/contact", {
          headers: { Referer: "https://evil.example/form" },
        }),
      ),
    ).toBe(false);
  });

  it("allows same-host referers when no origin is provided", async () => {
    const { isAllowedFormOrigin } = await importModule();

    expect(
      isAllowedFormOrigin(
        new Request("https://template.test/api/contact", {
          headers: { Referer: "https://template.test/form" },
        }),
      ),
    ).toBe(true);
  });

  it("allows the configured number of attempts, then blocks until the window ends", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    vi.stubEnv("FORM_RATE_LIMIT_MAX", "2");
    const { checkFormRateLimit } = await importModule();
    const attempt = () => checkFormRateLimit("203.0.113.1", "contact");

    expect(await attempt()).toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect(await attempt()).toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect(await attempt()).toEqual({ allowed: false, retryAfterSeconds: 600 });

    vi.advanceTimersByTime(9 * 60 * 1000);
    expect(await attempt()).toEqual({ allowed: false, retryAfterSeconds: 60 });

    vi.advanceTimersByTime(60 * 1000);
    expect(await attempt()).toEqual({ allowed: true, retryAfterSeconds: 0 });
  });

  it("uses the default limit when the configured maximum is zero", async () => {
    vi.stubEnv("FORM_RATE_LIMIT_MAX", "0");
    const { checkFormRateLimit } = await importModule();
    const attempt = () => checkFormRateLimit("203.0.113.1", "contact");

    for (let count = 0; count < 6; count += 1) {
      expect((await attempt()).allowed).toBe(true);
    }
    expect((await attempt()).allowed).toBe(false);
  });

  it("counts clients and forms separately", async () => {
    vi.stubEnv("FORM_RATE_LIMIT_MAX", "1");
    const { checkFormRateLimit } = await importModule();

    expect((await checkFormRateLimit("203.0.113.1", "contact")).allowed).toBe(true);
    expect((await checkFormRateLimit("203.0.113.1", "contact")).allowed).toBe(false);
    expect((await checkFormRateLimit("203.0.113.2", "contact")).allowed).toBe(true);
    expect((await checkFormRateLimit("203.0.113.1", "email-capture")).allowed).toBe(true);
  });
});
