# Landing page

A landing site with static pages and server-side form endpoints (Astro 7, Tailwind 4) for a SaaS product: home, pricing, blog, FAQ, about, contact and
legal pages. The web app handles signup, login and payment for visitors who follow the site’s links. [Flutter and React Native](../../docs/ARCHITECTURE.md#mobile-clients) use the same backend for customer accounts.

- Text, prices and links live in JSON and Markdown files, which are validated during the build.
- Contact form and email signup, stored in Firestore, sent by Mailgun, or both.
- Optional PostHog, Google, Meta and LinkedIn analytics require consent. Configured Sentry error reporting runs independently.
- SEO defaults: canonical addresses, social cards, structured data, sitemap and robots.txt.

It works without any optional configuration: unconfigured forms, tools and the consent banner are simply not shown.

<img src="docs/desktop.webp" alt="Homepage on a desktop screen" width="640" /> <img src="docs/mobile.webp" alt="Homepage on a phone" width="172" />

## Start

You need Node 24. The commands run in this folder.

```bash
npm ci
cp .env.example .env
npm run dev        # http://localhost:4321
```

The links to the app point to `PUBLIC_APP_URL`, which is `http://localhost:5174` in `.env.example`.

Run `npm run test:build` for local production-build checks with synthetic values. A deployment needs the environment and catalog settings in [SETUP.md](SETUP.md#5-deploy).

[SETUP.md](SETUP.md) explains how to replace the placeholders, configure the integrations and deploy.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build for Vercel, in `.vercel/output` |
| `npm run lint` / `npm run check` | ESLint / Astro and TypeScript checks |
| `npm test` / `npm run coverage` | Unit tests / with the 100% coverage gate |
| `npm run test:build` | Builds twice, with and without optional configuration, and checks links, scripts and secrets in the output. `-- configured` or `-- minimal` checks one of them |

## Where things are

| Path | Contents |
| --- | --- |
| `src/content/`, `src/data/navigation.json` | Every text, price and link |
| `src/assets/images/` | Pictures. Photos are resized and converted during the build |
| `src/styles/global.css` | Colors and fonts, at the top of the file |
| `src/pages/`, `src/components/`, `src/layouts/`, `src/styles/` | Pages and design |
| `src/lib/links.ts` | The only place that builds links to the web app |
| `src/lib/analytics/` | Consent and optional tools |
| `src/lib/leads/`, `src/pages/api/` | The two form endpoints |
| `scripts/production-config.mjs` | Stops a production deployment with missing or placeholder values |

Known limits are in [docs/KNOWN_LIMITATIONS.md](../../docs/KNOWN_LIMITATIONS.md).

## Assets

The images in `public/` and `src/assets/` are original abstract artwork made for this template. The fonts Manrope, Bricolage
Grotesque and Lilita One come from the `@fontsource` packages, are licensed under the SIL Open Font License 1.1
and are served from your own domain. The build includes their [license texts](public/licenses).

### Release pricing and link checks

`npm run check:pricing` compares the fixed offers in `src/content/pricing.json` with the demo catalog
used by the API seed for local checks. Production builds with fixed-price offers require
`LANDING_CATALOG_FILE` pointing to an export of the intended release catalog, with
`plans` and `products` arrays. Entries carry `id`, `priceCents`, and `currency`. Plan entries also
carry `interval` as `MONTH` or `YEAR`. Declared fixed terms and the formatted price must agree with
the catalog. Set the translated labels in `intervalLabels` and use the matching label in each fixed
offer's `priceNote`. Set `variablePrice: true` explicitly for variable-price copy. When a snapshot
is provided, all referenced plan and product IDs must exist in it, including variable-price offers.
Contact offers can use `href`, and variable-only pages can build without a snapshot. The check runs
with `npm run test:build` and makes no service calls.

Set `LANDING_EXTERNAL_LINK_ORIGINS` to a comma-separated list of HTTPS origins your project links to.
The build check still validates internal routes and anchors.
