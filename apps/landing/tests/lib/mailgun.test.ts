import { beforeEach, describe, expect, it, vi } from "vitest";
import { isMailgunConfigured, sendMail } from "../../src/lib/mailgun";

const mail = { to: "team@acme.dev", subject: "Hi & bye", html: "<p>Hi</p>", text: "Hi" };
const fetchMock = vi.fn();

describe("mailgun", () => {
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("MAILGUN_API_KEY", "abc");
    vi.stubEnv("MAILGUN_DOMAIN", "mg.acme.dev");
  });

  it("sends a message through the messages API", async () => {
    await sendMail({ ...mail, replyTo: "visitor@example.com" });

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://api.mailgun.net/v3/mg.acme.dev/messages");
    expect(init.headers.Authorization).toBe(`Basic ${btoa("api:abc")}`);
    expect(Object.fromEntries(init.body)).toEqual({ ...mail, from: "noreply@mg.acme.dev", "h:Reply-To": "visitor@example.com" });
  });

  it("uses the configured region, user and sender", async () => {
    vi.stubEnv("MAILGUN_URL", "https://api.eu.mailgun.net/");
    vi.stubEnv("MAILGUN_USERNAME", "ops");
    vi.stubEnv("MAILGUN_FROM", "Acme <hello@acme.dev>");
    await sendMail(mail);

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://api.eu.mailgun.net/v3/mg.acme.dev/messages");
    expect(init.headers.Authorization).toBe(`Basic ${btoa("ops:abc")}`);
    expect(init.body.get("from")).toBe("Acme <hello@acme.dev>");
    expect(init.body.has("h:Reply-To")).toBe(false);
  });

  it("fails when Mailgun refuses the message or is not configured", async () => {
    fetchMock.mockResolvedValue(new Response("no", { status: 401 }));
    await expect(sendMail(mail)).rejects.toThrow("status 401");

    vi.stubEnv("MAILGUN_API_KEY", "");
    expect(isMailgunConfigured()).toBe(false);
    await expect(sendMail(mail)).rejects.toThrow("not configured");
  });
});
