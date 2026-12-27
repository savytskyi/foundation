import { beforeEach, describe, expect, it, vi } from "vitest";

const sendMail = vi.fn();
const isMailgunConfigured = vi.fn();

const importModule = async () => {
  vi.resetModules();
  vi.doMock("../../src/lib/content", () => ({
    site: { name: "Acme", company: { email: "alerts@template.test" } },
  }));
  vi.doMock("../../src/lib/mailgun", () => ({ isMailgunConfigured, sendMail }));

  return import("../../src/lib/alerts");
};

describe("operational alerts", () => {
  beforeEach(() => {
    sendMail.mockReset();
    isMailgunConfigured.mockReset();
  });

  it("returns early when alerts cannot be delivered", async () => {
    isMailgunConfigured.mockReturnValue(false);
    const { sendOperationalAlert } = await importModule();

    await sendOperationalAlert({
      title: "Broken",
      message: "Something failed",
    });

    expect(sendMail).not.toHaveBeenCalled();
  });

  it("uses default dedupe settings and handles missing errors", async () => {
    isMailgunConfigured.mockReturnValue(true);
    const { sendOperationalAlert } = await importModule();

    await sendOperationalAlert({
      title: "Heads up",
      message: "Background job lagging",
    });

    const payload = sendMail.mock.calls[0]?.[0];
    expect(payload?.html).toContain("Background job lagging");
    expect(payload?.text).toContain("Details:\n{}");
  });

  it("uses ALERTS_TO, or else the company email", async () => {
    isMailgunConfigured.mockReturnValue(true);
    vi.stubEnv("ALERTS_TO", "env-alerts@template.test");
    const { sendOperationalAlert } = await importModule();

    await sendOperationalAlert({ title: "One", message: "First" });
    vi.stubEnv("ALERTS_TO", "");
    await sendOperationalAlert({ title: "Two", message: "Second" });

    expect(sendMail.mock.calls.map(([mail]) => mail.to)).toEqual(["env-alerts@template.test", "alerts@template.test"]);
  });

  it("reports the request without its query, referer or user agent", async () => {
    isMailgunConfigured.mockReturnValue(true);
    const { sendOperationalAlert } = await importModule();

    await sendOperationalAlert({
      title: "Heads up",
      message: "Failed",
      request: new Request("https://template.test/api/contact?gclid=click-1", {
        method: "POST",
        headers: { Referer: "https://template.test/?fbclid=click-2", "User-Agent": "Browser" },
      }),
    });

    const { text } = sendMail.mock.calls[0]?.[0] ?? {};
    expect(text).toContain('"path": "/api/contact"');
    expect(text).not.toMatch(/click-|Browser/);
  });

  it("sends alert details and dedupes repeated alerts", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    vi.stubEnv("ALERT_DEDUP_WINDOW_MS", "1000");
    isMailgunConfigured.mockReturnValue(true);
    const { sendOperationalAlert } = await importModule();
    const request = new Request("https://template.test/api/contact", {
      method: "POST",
      headers: {
        Referer: "https://template.test/pricing",
        "User-Agent": "Test Agent",
      },
    });

    await sendOperationalAlert({
      title: "Contact form failed",
      message: "Could not deliver email",
      request,
      error: new Error("boom"),
    });
    await sendOperationalAlert({
      title: "Contact form failed",
      message: "Could not deliver email",
      request,
      error: new Error("boom"),
    });

    vi.advanceTimersByTime(1001);

    await sendOperationalAlert({
      title: "Contact form failed",
      message: "Could not deliver email",
      request,
      error: new Error("boom"),
    });

    expect(sendMail).toHaveBeenCalledTimes(2);
    const payload = sendMail.mock.calls[0]?.[0];
    expect(payload?.subject).toBe("[Acme] Contact form failed");
    expect(payload?.html).toContain("/api/contact");
    expect(payload?.html).toContain("Could not deliver email");
    expect(payload?.html).toContain("boom");
    expect(payload?.text).toContain("Could not deliver email");
  });

  it("swallows mail delivery failures", async () => {
    vi.stubEnv("ALERT_DEDUP_WINDOW_MS", "invalid");
    isMailgunConfigured.mockReturnValue(true);
    sendMail.mockRejectedValueOnce(new Error("mail failed"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const { sendOperationalAlert } = await importModule();

    // An error that cannot be written as JSON.
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    await sendOperationalAlert({
      title: "Broken",
      message: "Something failed",
      error: circular,
    });

    await expect(sendOperationalAlert({ title: "Again", message: "Failed", error: "simple string" })).resolves.toBeUndefined();

    expect(consoleError).toHaveBeenCalledWith("Error sending operational alert:", expect.any(Error));
  });
});
