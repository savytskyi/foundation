import { describe, expect, it, vi } from "vitest";

const importModule = async () => {
  vi.resetModules();
  return import("../../src/lib/rateLimitStore");
};

describe("rate limit store", () => {
  it("treats one IPv6 /64 network as one client", async () => {
    const { toRateLimitKey } = await importModule();
    const key = (address: string) => toRateLimitKey(address, "contact");

    expect(key("2001:db8:1:2::1")).toBe(key("2001:0DB8:1:2:aaaa:bbbb:cccc:dddd"));
    expect(key("2001:db8::1")).toBe(key("2001:db8:0:0:9::1"));
    expect(key("2001:db8:1:2::1")).not.toBe(key("2001:db8:1:3::1"));
    expect(key("::ffff:203.0.113.1")).toBe(key("203.0.113.1"));
    expect(key("203.0.113.1")).not.toBe(key("203.0.113.2"));
  });

  it("uses the service account as the hash key, so instances agree and outsiders cannot recompute it", async () => {
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", "account-a");
    const first = (await importModule()).toRateLimitKey("203.0.113.1", "contact");
    const second = (await importModule()).toRateLimitKey("203.0.113.1", "contact");
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", "account-b");
    const other = (await importModule()).toRateLimitKey("203.0.113.1", "contact");

    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(second).toBe(first);
    expect(other).not.toBe(first);
  });

  it("drops the oldest entry when memory is full", async () => {
    const { countInMemory } = await importModule();
    const window = { max: 5, windowMs: 60_000 };

    for (let index = 0; index <= 10_000; index += 1) {
      countInMemory(`client-${index}`, window);
    }

    expect(countInMemory("client-10000", window).count).toBe(2);
    expect(countInMemory("client-0", window).count).toBe(1);
  });
});
