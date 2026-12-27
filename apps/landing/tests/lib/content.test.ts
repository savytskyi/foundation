import { describe, expect, it, vi } from "vitest";
import pricingJson from "../../src/content/pricing.json";

const importWithPlan = async (plan: Record<string, unknown>) => {
  vi.resetModules();
  vi.stubEnv("PUBLIC_APP_URL", "https://app.acme.dev");
  const base = { ...pricingJson.plans[0], planId: undefined };
  vi.doMock("../../src/content/pricing.json", () => ({ default: { ...pricingJson, plans: [{ ...base, ...plan }] } }));
  return import("../../src/lib/content");
};

describe("content", () => {
  it("sends every shipped plan to registration in the web app", async () => {
    vi.resetModules();
    vi.doUnmock("../../src/content/pricing.json");
    vi.stubEnv("PUBLIC_APP_URL", "https://app.acme.dev");
    const { pricing, site } = await import("../../src/lib/content");

    expect(pricing.plans.map(({ href }) => href)).toEqual([
      "https://app.acme.dev/signup?plan=sub.monthly",
      "https://app.acme.dev/signup?plan=sub.annual",
      "https://app.acme.dev/signup?product=premium_package",
    ]);
    expect(site.cta.loginHref).toBe("https://app.acme.dev/login");
  });

  it("ships without invented customers", async () => {
    vi.resetModules();
    const { home } = await import("../../src/lib/content");

    expect(home.testimonials.items).toEqual([]);
    expect(home.socialProof.logos).toEqual([]);
  });

  it("accepts a plan with its own link, such as a sales contact", async () => {
    expect((await importWithPlan({ href: "/contact" })).pricing.plans[0]?.href).toBe("/contact");
  });

  it("names the damaged file", async () => {
    vi.resetModules();
    vi.doMock("../../src/content/pricing.json", () => ({ default: null }));
    await expect(import("../../src/lib/content")).rejects.toThrow(/Invalid pricing.* content: root/);
  });

  it.each([
    [{}, "exactly one"],
    [{ planId: "sub.monthly", productId: "credits" }, "exactly one"],
    [{ planId: "sub monthly" }, "backend catalogue"],
    [{ href: "javascript:alert(1)" }, "Expected a path"],
  ])("refuses the plan %o", async (plan, message) => {
    await expect(importWithPlan(plan)).rejects.toThrow(message);
  });
});
