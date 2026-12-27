import { describe, expect, it, vi } from "vitest";

const importModule = async () => {
  vi.resetModules();
  vi.doMock("../../src/lib/content", () => ({
    site: {
      company: {
        email: "legal@example.com",
        name: "Example Co",
      },
      name: "Example Product",
    },
  }));
  vi.doMock("../../src/lib/seo", () => ({
    getSiteUrl: () => "https://example.com",
  }));

  return import("../../src/lib/legalCopy");
};

describe("legal copy helpers", () => {
  it("resolves configured legal tokens and preserves unknown placeholders", async () => {
    const { resolveLegalText } = await importModule();

    expect(
      resolveLegalText(
        "{{siteName}} is operated by {{companyName}}. Email {{contactEmail}} or {{companyEmail}}. Visit {{siteUrl}}. Keep {{unknownToken}}.",
      ),
    ).toBe("Example Product is operated by Example Co. Email legal@example.com or legal@example.com. Visit https://example.com. Keep {{unknownToken}}.");
  });
});
