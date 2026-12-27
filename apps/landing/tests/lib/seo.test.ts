import { describe, expect, it, vi } from "vitest";

const importModule = async () => {
  vi.resetModules();
  vi.doMock("../../src/lib/content.ts", () => ({
    site: {
      url: "https://fallback.example/",
      defaultOgImage: "/og-default.png",
    },
  }));
  return import("../../src/lib/seo.ts");
};

describe("seo helpers", () => {
  it("uses the configured site url and trims a trailing slash", async () => {
    vi.stubEnv("SITE_URL", "https://template.test/");
    const { getSiteUrl } = await importModule();

    expect(getSiteUrl()).toBe("https://template.test");
  });

  it("falls back to the content site url when no env is set", async () => {
    const { getSiteUrl } = await importModule();

    expect(getSiteUrl()).toBe("https://fallback.example");
  });

  it("detects placeholder urls safely", async () => {
    const { isPlaceholderSiteUrl } = await importModule();

    expect(isPlaceholderSiteUrl("https://demo.example")).toBe(true);
    expect(isPlaceholderSiteUrl("not-a-url")).toBe(false);
  });

  it("prevents indexing when the active site url is a placeholder", async () => {
    vi.stubEnv("SITE_URL", "https://demo.example");
    const { shouldPreventIndexing } = await importModule();

    expect(shouldPreventIndexing()).toBe(true);
  });

  it("builds canonical urls", async () => {
    vi.stubEnv("SITE_URL", "https://template.test");
    const { ensureLeadingSlash, toCanonicalUrl } = await importModule();

    expect(ensureLeadingSlash("pricing")).toBe("/pricing");
    expect(toCanonicalUrl("/")).toBe("https://template.test/");
    expect(toCanonicalUrl("pricing")).toBe("https://template.test/pricing");
  });

  it("builds og image urls", async () => {
    vi.stubEnv("SITE_URL", "https://template.test");
    const { toOgImageUrl } = await importModule();

    expect(toOgImageUrl("https://cdn.example/og.png")).toBe("https://cdn.example/og.png");
    expect(toOgImageUrl("/social.png")).toBe("https://template.test/social.png");
    expect(toOgImageUrl()).toBe("https://template.test/og-default.png");
    // Social networks do not show SVG images.
    expect(toOgImageUrl("/images/blog-1.svg")).toBe("https://template.test/og-default.png");
  });
});
