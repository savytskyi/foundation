import { getCollection, type CollectionEntry } from "astro:content";
import { site } from "./content";

export type BlogPost = CollectionEntry<"blog">;

/** Published posts, newest first. */
export const getPosts = async (): Promise<BlogPost[]> =>
  (await getCollection("blog", ({ data }) => !data.draft)).sort(
    (a, b) => b.data.pubDate.getTime() - a.data.pubDate.getTime(),
  );

export const getPostPath = (post: BlogPost): string => `/blog/${post.id}`;

/** Dates in Markdown have no time, so they are read as UTC and must be shown as UTC. */
export const formatDate = (date: Date, month: "short" | "long"): string =>
  date.toLocaleDateString(site.locale, { month, day: "numeric", year: "numeric", timeZone: "UTC" });
