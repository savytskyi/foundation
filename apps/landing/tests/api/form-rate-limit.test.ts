import type { APIRoute } from "astro";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeFirestore } from "../fakeFirestore";
import { callRoute } from "../helpers";

const LIMIT = 6;

let store = createFakeFirestore();
const getLeadStoreFirestore = vi.fn();

const loadRoute = async (name: "contact" | "email-capture"): Promise<APIRoute> => {
  vi.resetModules();
  vi.doMock("../../src/lib/leads/firestore.ts", () => ({ getLeadStoreFirestore }));
  vi.doMock("../../src/lib/leads/store.ts", () => ({ storeLead: vi.fn() }));
  vi.doMock("../../src/lib/leads/mailer.ts", () => ({ sendLeadNotification: vi.fn(), isAutoReplyEnabled: () => false }));

  const routes = {
    contact: () => import("../../src/pages/api/contact"),
    "email-capture": () => import("../../src/pages/api/email-capture"),
  };
  return (await routes[name]()).POST;
};

const createRequest = (headers: Record<string, string> = {}) =>
  new Request("https://template.test/api/form", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Origin: "https://template.test",
      ...headers,
    },
    body: JSON.stringify({
      name: "Taylor",
      email: "taylor@example.com",
      message: "Hello",
    }),
  });

const submit = async (
  route: APIRoute,
  { times = 1, headers = {}, address }: { times?: number; headers?: Record<string, string>; address?: string } = {},
): Promise<number[]> => {
  const statuses: number[] = [];

  for (let index = 0; index < times; index += 1) {
    statuses.push((await callRoute(route, createRequest(headers), address)).status);
  }

  return statuses;
};

const allowedThenBlocked = [...Array<number>(LIMIT).fill(200), 429];

describe("form rate limit", () => {
  beforeEach(() => {
    store = createFakeFirestore();
    getLeadStoreFirestore.mockReset().mockImplementation(() => store.firestore);
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", "configured");
  });

  it.each(["contact", "email-capture"] as const)("limits %s without any cookie", async (name) => {
    const route = await loadRoute(name);

    expect(await submit(route, { times: LIMIT + 1 })).toEqual(allowedThenBlocked);
  });

  it("ignores a forged counter cookie", async () => {
    const forged = Buffer.from(JSON.stringify({ count: 0, resetAt: Date.now() + 600_000 })).toString("base64url");
    const route = await loadRoute("contact");

    expect(await submit(route, { times: LIMIT + 1, headers: { Cookie: `bf-rate-contact=${forged}` } }))
      .toEqual(allowedThenBlocked);
  });

  it("ignores client IP headers set by the visitor", async () => {
    const route = await loadRoute("contact");
    const statuses: number[] = [];

    for (let index = 0; index <= LIMIT; index += 1) {
      const headers = { "x-forwarded-for": `198.51.100.${index}`, "x-real-ip": `198.51.100.${index}`, "cf-connecting-ip": `198.51.100.${index}` };
      statuses.push(...await submit(route, { headers }));
    }

    expect(statuses).toEqual(allowedThenBlocked);
  });

  it("sends Retry-After and does not block other clients", async () => {
    const route = await loadRoute("contact");
    await submit(route, { times: LIMIT });

    const blocked = await callRoute(route, createRequest());
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await submit(route, { address: "203.0.113.2" })).toEqual([200]);
  });

  it("keeps the count across server instances and does not store the address", async () => {
    await submit(await loadRoute("contact"), { times: LIMIT });

    // Loading the route again starts with empty memory, like a new serverless instance.
    expect(await submit(await loadRoute("contact"))).toEqual([429]);

    const documents = store.list("form_rate_limits");
    expect(Object.keys(documents)).toHaveLength(1);
    expect(JSON.stringify(documents)).not.toContain("203.0.113.1");
  });

  it("counts parallel submissions exactly", async () => {
    const route = await loadRoute("contact");
    const responses = await Promise.all(Array.from({ length: 20 }, () => callRoute(route, createRequest())));

    expect(responses.filter((response) => response.status === 200)).toHaveLength(LIMIT);
  });

  it("still limits from memory when Firestore fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    getLeadStoreFirestore.mockImplementation(() => {
      throw new Error("unavailable");
    });
    const route = await loadRoute("contact");

    expect(await submit(route, { times: LIMIT + 1 })).toEqual(allowedThenBlocked);
    expect(errorSpy).toHaveBeenCalledWith("Rate limit store failed, using the in-memory limit:", expect.any(Error));
  });

  it("uses memory when Firestore is not configured", async () => {
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", "");
    vi.stubEnv("MAILGUN_API_KEY", "abc");
    vi.stubEnv("MAILGUN_DOMAIN", "mg.template.test");
    const route = await loadRoute("email-capture");

    expect(await submit(route, { times: LIMIT + 1 })).toEqual(allowedThenBlocked);
    expect(getLeadStoreFirestore).not.toHaveBeenCalled();
  });
});
