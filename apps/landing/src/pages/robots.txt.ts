import { getSiteUrl, shouldPreventIndexing } from "../lib/seo";

const siteUrl = getSiteUrl();

export function GET() {
  const body = shouldPreventIndexing()
    ? `User-agent: *
Disallow: /`
    : `User-agent: *
Allow: /

Sitemap: ${siteUrl}/sitemap-index.xml`;

  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}
