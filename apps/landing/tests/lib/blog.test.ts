import { describe, expect, it, vi } from "vitest";

const entries = [
  { id: "old", data: { draft: false, pubDate: new Date("2026-01-01") } },
  { id: "draft", data: { draft: true, pubDate: new Date("2026-03-01") } },
  { id: "new", data: { draft: false, pubDate: new Date("2026-02-01") } },
];

vi.mock("astro:content", () => ({
  getCollection: async (_name: string, filter: (entry: (typeof entries)[number]) => boolean) => entries.filter(filter),
}));

describe("blog", () => {
  it("lists published posts, newest first", async () => {
    const { getPostPath, getPosts } = await import("../../src/lib/blog");
    expect((await getPosts()).map(getPostPath)).toEqual(["/blog/new", "/blog/old"]);
  });

  it("shows the date of the file in every time zone", async () => {
    const { formatDate } = await import("../../src/lib/blog");
    expect(formatDate(new Date("2026-02-01"), "short")).toBe("Feb 1, 2026");
    expect(formatDate(new Date("2026-02-01T23:30:00Z"), "long")).toBe("February 1, 2026");
  });
});
