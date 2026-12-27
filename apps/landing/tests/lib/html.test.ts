import { describe, expect, it } from "vitest";
import { escapeHtml } from "../../src/lib/html";

describe("escapeHtml", () => {
  it("escapes all supported characters", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });

  it("leaves safe strings unchanged", () => {
    expect(escapeHtml("Launch faster")).toBe("Launch faster");
  });
});
