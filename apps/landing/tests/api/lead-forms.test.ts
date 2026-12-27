import type { APIRoute } from "astro";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { callRoute, readJson } from "../helpers";

const storeLead = vi.fn();
const sendMail = vi.fn();

vi.mock("../../src/lib/leads/store", () => ({ storeLead }));
vi.mock("../../src/lib/mailgun", async (importOriginal) => ({ ...(await importOriginal<object>()), sendMail }));

const loadRoute = async (name: "contact" | "email-capture"): Promise<APIRoute> => {
  vi.resetModules();
  return (name === "contact" ? await import("../../src/pages/api/contact") : await import("../../src/pages/api/email-capture")).POST;
};

const fields = { name: "Taylor", email: "taylor@example.com", message: "Hello <b>there</b>\nBye" };

const createRequest = (body: Record<string, string> = fields, headers: Record<string, string> = {}) => {
  const form = new FormData();
  Object.entries(body).forEach(([name, value]) => form.set(name, value));
  return new Request("https://template.test/api/form", {
    method: "POST",
    headers: { Accept: "application/json", Origin: "https://template.test", ...headers },
    body: form,
  });
};

const useStore = () => vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", "configured");
const useMail = () => {
  vi.stubEnv("MAILGUN_API_KEY", "abc");
  vi.stubEnv("MAILGUN_DOMAIN", "mg.template.test");
};

describe("lead forms", () => {
  beforeEach(() => {
    storeLead.mockReset().mockResolvedValue(undefined);
    sendMail.mockReset().mockResolvedValue(undefined);
    // The rate limiter falls back to memory, because the test service account is not valid.
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("is not available when no destination is configured", async () => {
    const response = await callRoute(await loadRoute("contact"), createRequest());
    expect(response.status).toBe(404);
  });

  it("stores and mails a contact message with escaped content", async () => {
    useStore();
    useMail();
    const response = await callRoute(await loadRoute("contact"), createRequest(fields, { Referer: "https://template.test/contact?gclid=click-1" }));

    expect(response.status).toBe(200);
    expect(await readJson(response)).toEqual({ message: "Thanks! Your message was sent." });
    expect(storeLead).toHaveBeenCalledWith({ source: "contact_form", ...fields, message: expect.stringMatching(/^Hello <b>there<\/b>\r?\nBye$/), page: "/contact", attribution: {}, submittedAt: expect.any(String) });
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0]?.[0]).toMatchObject({ to: "hello@yourdomain.example", replyTo: "taylor@example.com" });
    expect(sendMail.mock.calls[0]?.[0].html).toMatch(/Hello &lt;b&gt;there&lt;\/b&gt;\r?<br \/>Bye/);
    expect(JSON.stringify(sendMail.mock.calls)).not.toContain("click-1");
  });

  it.each(["contact", "email-capture"] as const)("delivers a submission from a long-lived %s tab", async (route) => {
    useStore();
    const startedAt = String(Date.now() - 25 * 60 * 60 * 1000);
    const handler = await loadRoute(route);
    const response = await callRoute(handler, createRequest({ ...fields, startedAt }));
    expect(response.status).toBe(200);
    expect(storeLead).toHaveBeenCalledOnce();
    expect(storeLead).toHaveBeenCalledWith(expect.objectContaining({ email: fields.email }));
    const bot = await callRoute(handler, createRequest({ ...fields, startedAt, company: "automation" }));
    expect(bot.status).toBe(200);
    expect(storeLead).toHaveBeenCalledOnce();
  });

  it("works with only Mailgun, and replies automatically when enabled", async () => {
    useMail();
    vi.stubEnv("EMAIL_CAPTURE_TO", "growth@template.test");
    vi.stubEnv("EMAIL_CAPTURE_AUTO_REPLY_ENABLED", "true");
    const response = await callRoute(
      await loadRoute("email-capture"),
      createRequest({ email: "taylor@example.com", attribution: JSON.stringify({ utm_source: "news", other: "x" }) }),
    );

    expect(response.status).toBe(200);
    expect(storeLead).not.toHaveBeenCalled();
    expect(sendMail.mock.calls.map(([mail]) => mail.to)).toEqual(["growth@template.test", "taylor@example.com"]);
    expect(sendMail.mock.calls[0]?.[0].text).toContain("utm_source: news");
    expect(sendMail.mock.calls[0]?.[0].text).not.toContain("other");
  });

  it("mails contact messages to the configured recipient too", async () => {
    useMail();
    vi.stubEnv("EMAIL_CAPTURE_TO", "growth@template.test");
    await callRoute(await loadRoute("contact"), createRequest());

    expect(sendMail.mock.calls[0]?.[0].to).toBe("growth@template.test");
  });

  it("still accepts the signup when the auto-reply fails", async () => {
    useMail();
    vi.stubEnv("EMAIL_CAPTURE_AUTO_REPLY_ENABLED", "true");
    sendMail.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("refused"));
    expect((await callRoute(await loadRoute("email-capture"), createRequest())).status).toBe(200);
  });

  it("accepts a lead that reached one of two destinations, and alerts the owner", async () => {
    useStore();
    useMail();
    storeLead.mockRejectedValue(new Error("store down"));
    const response = await callRoute(await loadRoute("contact"), createRequest());

    expect(response.status).toBe(200);
    expect(sendMail.mock.calls.map(([mail]) => mail.subject)).toEqual([
      "New Your Product contact message",
      "[Your Product] Lead only partly delivered",
    ]);
  });

  it("reports an error when the lead reached no destination", async () => {
    useMail();
    sendMail.mockRejectedValue(new Error("mail down"));
    const response = await callRoute(await loadRoute("contact"), createRequest());

    expect(response.status).toBe(500);
    expect((await readJson<{ message: string }>(response)).message).toContain("could not send");
  });

  it.each([
    [{ ...fields, name: "" }, "name"],
    [{ ...fields, name: "x".repeat(121) }, "name"],
    [{ ...fields, email: "nope" }, "email"],
    [{ ...fields, email: `${"x".repeat(320)}@example.com` }, "email"],
    [{ ...fields, message: "" }, "message"],
    [{ ...fields, message: "x".repeat(5001) }, "message"],
  ])("refuses invalid input %#", async (body, field) => {
    useStore();
    const response = await callRoute(await loadRoute("contact"), createRequest(body));

    expect(response.status).toBe(400);
    expect((await readJson<{ message: string }>(response)).message).toContain(field);
    expect(storeLead).not.toHaveBeenCalled();
  });

  it("refuses other origins, oversized and unreadable bodies", async () => {
    useStore();
    const route = await loadRoute("contact");
    const json = (body: string) =>
      new Request("https://template.test/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "https://template.test" },
        body,
      });

    expect((await callRoute(route, createRequest(fields, { Origin: "https://evil.test" }))).status).toBe(403);
    expect((await callRoute(route, json(JSON.stringify({ message: "x".repeat(70_000) })))).status).toBe(413);
    expect((await callRoute(route, json("{"))).status).toBe(400);
    expect((await callRoute(route, json(JSON.stringify(fields)))).status).toBe(200);
  });

  it("pretends to accept bots without storing anything", async () => {
    useStore();
    const response = await callRoute(await loadRoute("contact"), createRequest({ ...fields, company: "Bot Inc" }));

    expect(response.status).toBe(200);
    expect(storeLead).not.toHaveBeenCalled();
  });

  it("redirects a normal form post, but never to another site", async () => {
    useStore();
    const post = async (redirectTo: string) =>
      (await callRoute(await loadRoute("email-capture"), createRequest({ ...fields, redirectTo }, { Accept: "text/html" }))).headers.get("location");

    expect(await post("/thank-you")).toBe("https://template.test/thank-you");
    expect(await post("https://evil.test/")).toBe("https://template.test/thank-you");
  });
});
