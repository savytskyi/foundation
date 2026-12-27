import { site } from "./content";
import { readEnv } from "./env";

export function getSiteUrl(): string {
  const configuredUrl = readEnv("SITE_URL") ?? site.url;
  return configuredUrl.endsWith("/") ? configuredUrl.slice(0, -1) : configuredUrl;
}

export function isPlaceholderSiteUrl(value: string): boolean {
  try {
    return new URL(value).hostname.endsWith(".example");
  } catch {
    return false;
  }
}

export function shouldPreventIndexing(): boolean {
  return isPlaceholderSiteUrl(getSiteUrl());
}

export function ensureLeadingSlash(pathname: string): string {
  return pathname.startsWith("/") ? pathname : `/${pathname}`;
}

export function toCanonicalUrl(pathname: string): string {
  const normalizedPath = ensureLeadingSlash(pathname === "/" ? "" : pathname);
  return `${getSiteUrl()}${normalizedPath}`;
}

export function toOgImageUrl(imagePath?: string): string {
  // Social networks do not show SVG images.
  const source = imagePath && !imagePath.endsWith(".svg") ? imagePath : site.defaultOgImage;
  if (source.startsWith("http://") || source.startsWith("https://")) {
    return source;
  }
  return toCanonicalUrl(source);
}
