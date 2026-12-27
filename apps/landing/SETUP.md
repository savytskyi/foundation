# Setup

## 1. Replace the placeholders

Search for `Your Product`, `Your Company`, `yourdomain.example` and sample copy. The site must not go live with them.

| File | Contents |
| --- | --- |
| `src/content/site.json` | Product and company name, language, email, logo, social links, app paths, legal addresses, main buttons |
| `src/content/home.json` | Homepage, including the optional logos, testimonials and email signup |
| `src/content/pricing.json` | Plans and prices as shown on the site |
| `src/content/{about,contact,faq,blog}.json` | The other pages |
| `src/content/blog/*.md` | Articles. Fields: `title`, `description`, `pubDate`, `author`, `image`, `imageAlt`; optional `updatedDate`, `tags`, `draft` |
| `src/content/legal.json` | Privacy policy, terms and data deletion. **Template text: have a lawyer check it** |
| `src/content/ui.json` | Consent texts, form errors, thank-you page, 404 page, small labels |
| `src/data/navigation.json` | Menu and footer |
| `src/styles/global.css` | Colors and fonts, in the `:root` block. A new font is also imported and preloaded in `src/layouts/BaseLayout.astro` |
| `src/assets/images/` | Pictures. Content files name them without a path, such as `"image": "hero-main.svg"`. Photos (JPEG, PNG, WebP) can be large: the build makes small versions |
| `public/favicon.svg` | Logo and icon |
| `public/images/og-image.png` | 1200 × 630 card for social networks, which do not show SVG files. A blog post with a photo gets its own card |

`home.json` ships with empty lists for customer logos and testimonials, and these sections are hidden while empty.
Only add real customers who agreed to be named.

The homepage grids take any number of cards. If you change colors, check that small text keeps a contrast of 4.5:1.

A mistake in a JSON file stops the build with the name of the file and field.

### Links

A link in a content file is a path (`/pricing`), a full address, `mailto:` / `tel:`, or a name:

| Name | Goes to |
| --- | --- |
| `app:signup`, `app:login` | Registration and login in the web app |
| `legal:privacy`, `legal:terms`, `legal:dataDeletion` | The addresses in `site.json` → `legal`. Change them there if your legal pages are elsewhere |

## 2. Connect the web app

Set `PUBLIC_APP_URL` to the address of the web app. If its paths differ, change `app.loginPath` and
`app.signupPath` in `site.json`.

Every plan in `pricing.json` has exactly one of these fields:

| Field | Button goes to |
| --- | --- |
| `planId` | `{PUBLIC_APP_URL}/signup?plan={planId}` for a subscription |
| `productId` | `{PUBLIC_APP_URL}/signup?product={productId}` for a one-time product |
| `href` | Any other link, for example `/contact` for "Talk to us" |

The ids must be the ids of the plan or product in the backend catalogue: letters, digits, `.`, `_` and `-`, at most
64 characters. The web app checks the ID, carries it through registration, and opens the relevant billing or store screen. An id in an
address is only a wish of the visitor: price, purchase and access are decided by the backend.

Prices on this site are text. Change them together with the catalogue.

## 3. Forms

The contact form and the email signup appear when `FIREBASE_SERVICE_ACCOUNT`, or `MAILGUN_API_KEY` and
`MAILGUN_DOMAIN`, are set. You can also turn them off in `contact.json` (`form.enabled`) and `home.json`
(`emailCapture.enabled`).

- **Firestore** keeps one document per address in `lead_profiles`, each submission in `lead_events`, and the
  request limits in `form_rate_limits` (with a hash instead of the IP address). Add a Firestore TTL policy on the
  field `expiresAt` of `form_rate_limits`, and decide how long you keep leads.
- **Mailgun** sends each lead to `EMAIL_CAPTURE_TO`, or else to the company email.
- Without Firestore the request limit is counted in the memory of each server, so it is less strict.

If a lead reaches only one of the two, the visitor sees success and `ALERTS_TO` gets an email.

## 4. Optional tools and consent

| Variable | Tool | Visitor's choice |
| --- | --- | --- |
| `POSTHOG_API_KEY` | PostHog page views and events | Analytics |
| `POSTHOG_SESSION_REPLAY_ENABLED=true` | PostHog session recordings (off by default) | Analytics |
| `SENTRY_DSN` | Browser error reports | Analytics |
| `GOOGLE_TAG_ID`, `META_PIXEL_ID`, `LINKEDIN_PARTNER_ID` | Advertising tags | Marketing |

- Both choices are off until the visitor turns them on. Declining takes one click, like accepting.
- Before consent, or after declining, no library is loaded and nothing is sent or stored except the choice itself.
- After a withdrawal the tools are stopped, their first-party cookies and storage are deleted, and the page reloads.
  Data that a provider already received has to be deleted at the provider.
- Campaign parameters are passed to the app and stored with a lead only with consent: `utm_*` with the analytics
  choice, `gclid`, `fbclid` and `msclkid` with the marketing choice.
- This site sends no analytics from the server. With `SENTRY_DSN`, server errors are reported without address,
  headers or form content.
- The consent is valid for this site only. The web app has its own origin and must ask for itself.

If you change what the tools do, raise `CONSENT_VERSION` in `src/lib/analytics/consent.ts` to ask everybody again, and
update the privacy policy.

## 5. Deploy

The site is configured for Vercel: import the repository, choose `apps/landing` as root directory, set the variables from
`.env.example`, and deploy. For another
host, replace the adapter in `astro.config.mjs` ([Astro adapters](https://docs.astro.build/en/guides/on-demand-rendering/)).
The host must report the real client address, because the form limits depend on it.

- `SITE_URL` and `PUBLIC_APP_URL` must be public https addresses. A Vercel production build stops otherwise.
- With a `.example` address, the pages ask search engines not to index them.
- `vercel.json` sets security headers. Another host needs its own way to set them. `X-Frame-Options: DENY` stops other sites from embedding yours.
- Pages contain their configuration, so make a new deployment after changing a variable.
- Secrets are read when the server runs and are not part of the build output.

Before launch:

1. `npm run lint && npm run check && npm run coverage && npm run test:build`
2. On a preview, click every pricing button and check that the app shows the right plan.
3. Send both forms and check that the lead arrives.
4. With the network panel open, decline, accept and withdraw consent.
