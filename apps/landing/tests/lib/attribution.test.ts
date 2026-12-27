import { describe, expect, it } from "vitest";
import { ANALYTICS_PARAMS, parseAttribution, pickAttribution } from "../../src/lib/attribution";

describe("attribution", () => {
  it("keeps only known, usable parameters", () => {
    expect(parseAttribution(JSON.stringify({ utm_source: " news ", gclid: "g1", email: "a@b.c", utm_term: 5, utm_medium: " " })))
      .toEqual({ utm_source: "news", gclid: "g1" });
    expect(pickAttribution({ utm_source: "news", gclid: "g1" }, ANALYTICS_PARAMS)).toEqual({ utm_source: "news" });
    expect(parseAttribution({ utm_source: "x".repeat(500) }).utm_source).toHaveLength(200);
  });

  it.each([undefined, "", "{", "null", "5", 5])("ignores %s", (value) => {
    expect(parseAttribution(value)).toEqual({});
  });
});
