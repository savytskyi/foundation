import { beforeEach, describe, expect, it, vi } from "vitest";

const glob = vi.fn((options: unknown) => ({ loader: "glob", options }));
const defineCollection = vi.fn((config: unknown) => ({ collection: "defined", config }));

vi.mock("astro/loaders", () => ({ glob }));
vi.mock("astro:content", () => ({ defineCollection }));

describe("content collection config", () => {
  beforeEach(() => {
    vi.resetModules();
    glob.mockClear();
    defineCollection.mockClear();
  });

  it("configures the blog collection loader and schema defaults", async () => {
    const { collections } = await import("../src/content.config");

    expect(glob).toHaveBeenCalledWith({
      pattern: "**/*.{md,mdx}",
      base: "./src/content/blog",
    });
    expect(defineCollection).toHaveBeenCalledTimes(1);
    expect(collections).toEqual({
      blog: expect.objectContaining({ collection: "defined" }),
    });

    const blogConfig = defineCollection.mock.calls[0]?.[0] as {
      schema: { parse: (value: unknown) => unknown };
    };
    expect(blogConfig.schema.parse({
      title: "Launch",
      description: "A launch note",
      pubDate: "2026-01-02",
      author: "Team",
      image: "/image.png",
      imageAlt: "Image",
    })).toMatchObject({
      draft: false,
      tags: [],
      pubDate: expect.any(Date),
    });
  });
});
