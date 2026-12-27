import { describe, expect, it, vi } from "vitest";

const importModule = async (preventIndexing: boolean) => {
  vi.resetModules();
  vi.doMock("../../src/lib/seo.ts", () => ({
    getSiteUrl: () => "https://template.test",
    shouldPreventIndexing: () => preventIndexing,
  }));
  return import("../../src/pages/robots.txt.ts");
};

describe("robots route", () => {
  it("disallows crawling when indexing is disabled", async () => {
    const { GET } = await importModule(true);
    const response = GET();

    expect(await response.text()).toBe("User-agent: *\nDisallow: /");
  });

  it("returns a sitemap when indexing is allowed", async () => {
    const { GET } = await importModule(false);
    const response = GET();

    expect(await response.text()).toContain("Sitemap: https://template.test/sitemap-index.xml");
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  });
});
