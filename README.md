# SaaS Foundation

**The parts almost every SaaS needs, wired together so you can get to the part that makes yours different.**

[![Flutter CI](https://github.com/savytskyi/foundation/actions/workflows/mobile.yml/badge.svg?branch=main)](.github/workflows/mobile.yml)
[![React Native CI](https://github.com/savytskyi/foundation/actions/workflows/mobile-react-native.yml/badge.svg?branch=main)](.github/workflows/mobile-react-native.yml)

[![Flutter and Dart](docs/assets/readme/badge-flutter.svg)](apps/mobile/README.md)
[![React Native and Expo](docs/assets/readme/badge-react-native.svg)](apps/mobile-react-native/README.md)

[Website](https://foundation.savytskyi.com) · [Features](#whats-included) · [Architecture](#how-it-fits-together) · [Quick start](#run-it-locally) · [Documentation](#documentation) · [v0.1.0](CHANGELOG.md#v010) · [MIT License](LICENSE) · [API checks](.github/workflows/api.yml) · [Web checks](.github/workflows/web.yml)

![A pixel-art cube assembles into Foundation’s Express API, OpenAPI contract, PostgreSQL and Redis services, web and mobile apps, admin panel, and landing site. Ship ideas. Skip boilerplate.](docs/assets/readme/foundation-isometric.gif)

Every time I start a new SaaS project, I end up building more or less the same things. Accounts, payments, subscriptions, an admin panel, a landing page. Then there are the less obvious bits: restoring mobile purchases, handling refunds, figuring out what a customer actually paid for, and tracking where they came from.

I'd rather build all of that once.

SaaS Foundation brings these pieces together in one open-source monorepo. It includes a shared backend, a customer web app, Flutter and React Native templates for iOS and Android, a staff admin panel, and a public website. The apps share the same backend for accounts, billing, and access.

You can start with just the API and web app, and choose either [Flutter](apps/mobile/README.md) or [React Native](apps/mobile-react-native/README.md) for your mobile app.

<table>
  <tr>
    <td width="64%" align="center">
      <img src="docs/assets/readme/web-overview.webp" alt="Customer web dashboard showing credit balance, subscription status, quick actions, and sign-in methods" width="100%">
    </td>
    <td width="18%" align="center">
      <img src="docs/assets/readme/mobile-home.webp" alt="Flutter home screen with shortcuts to chat, subscriptions, and the store" width="100%">
    </td>
    <td width="18%" align="center">
      <img src="docs/assets/readme/react-native-home.webp" alt="React Native home screen with shortcuts to chat, subscriptions, and the store" width="100%">
    </td>
  </tr>
  <tr>
    <td align="center"><sub>Web app – account overview</sub></td>
    <td align="center"><sub>Flutter app – home page</sub></td>
    <td align="center"><sub>React Native app – home page</sub></td>
  </tr>
</table>

## What's included

### Authentication & accounts

| Feature | What's included |
| --- | --- |
| Email and password | Registration and sign-in locally. Mailgun delivers verification and password recovery emails |
| Phone authentication | SMS verification codes via Twilio. Web phone flows also use Turnstile |
| Social sign-in | Google and Apple on React web. Google, Apple and Facebook on iOS and Android with either mobile template |
| Sessions | Shared API-side session management |
| Linked identities | Manage linked sign-in methods from the web app |
| Profiles | Edit account details. Photo uploads require Firebase Storage configuration |
| Privacy | Consent management, mobile privacy settings and account deletion |

### Payments, subscriptions & monetization

Billing is shared across the applications. The API handles payment verification, provider events and access decisions, so each client does not need its own interpretation of what a customer has purchased.

| | Web | iOS | Android |
| --- | --- | --- | --- |
| Primary checkout | Stripe | App Store | Google Play |
| Subscriptions | ✓ | ✓ | ✓ |
| One-time purchases | ✓ | ✓ | ✓ |
| Subscription management | Billing settings | App Store | Google Play |
| Restore store purchases | — | ✓ | ✓ |

- **Subscriptions:** recurring billing, renewal handling and subscription status.
- **Credit packs:** sell prepaid credits for usage-based products.
- **Permanent upgrades:** sell one-time purchases alongside subscriptions.
- **Payment methods:** manage saved cards where Stripe is configured. View Stripe invoices on the web.
- **Product catalog:** manage plans and products through the admin panel.
- **Entitlements:** centralize decisions about what a purchase or subscription unlocks.
- **Payment lifecycle:** verify payments and process provider webhooks, refunds and disputes.
- **Manual grants:** authorized staff can grant purchases or subscriptions and adjust credits.

The iOS and Android columns apply to both Flutter and React Native. Both include Stripe card flows for configurations that permit them. An account-only installation can disable billing in the API and clients. Google Play one-time orders support one unit. Test provider and store flows before enabling live checkout.

### Marketing, acquisition & attribution

The public website is connected to the signup flow, and acquisition information can follow the customer into their account.

- **Landing pages:** pricing, blog, FAQ, contact and legal pages.
- **Lead capture:** email signups and contact forms with Firestore or Mailgun configured.
- **SEO:** sitemap, structured data and social sharing previews.
- **Pricing-to-checkout journey:** carry a selected plan or product from the landing site into web registration.
- **Campaign attribution:** capture campaign tags, ad-click IDs and landing paths with consent.
- **Mobile attribution:** capture campaign information from incoming app links, with optional AppsFlyer integration.
- **Customer acquisition history:** inspect recorded attribution information directly in the admin user profile.
- **Analytics consent:** control analytics collection according to the user's consent.

[Landing site screenshots](apps/landing/README.md#landing-page)

### Messaging, audio & video calls

The mobile clients include optional direct messaging and calls.

- Direct messaging, recent conversation history and read state.
- Built-in polling or real-time messaging through PubNub.
- Audio and video calls with a configured LiveKit server.
- Call invitations, acceptance and rejection.
- Push notifications for new messages and incoming calls with the platform push services configured.
- iOS Universal Links and Android App Links for opening specific app screens.

[Flutter chat and calls](apps/mobile/docs/SERVICES.md#chat-and-calls) · [React Native integrations](apps/mobile-react-native/README.md#configure-a-deployment)

### Customer support & notifications

- Customer-facing FAQ screens and support request forms.
- Support email notifications with delivery retries when mail is configured.
- Device registration and Firebase push notifications.
- Firebase storage integration for profile photos.

### Administration

A separate React application for the people running the product.

- **Customer directory:** find accounts and review their status, credits, purchases, subscriptions and last-seen information.
- **Customer management:** inspect and update account details according to staff permissions.
- **Billing operations:** review billing history, adjust credits and grant purchases or subscriptions.
- **Catalog management:** manage the products and plans available to customers.
- **Acquisition history:** see recorded campaign information and acquisition sources for individual customers.
- **Staff accounts:** separate staff sign-in with authenticator-based MFA.
- **Role-based access:** support, billing and super-admin roles.

<p align="center">
  <img src="docs/assets/readme/admin-directory.webp" alt="Staff user directory showing account status, credits, subscriptions, purchases, and last seen" width="960">
  <br>
  <sub>Admin panel – user directory with synthetic accounts</sub>
</p>

### Development & infrastructure

The applications are intentionally kept separate, with the API owning shared business logic, billing and access decisions. Authentication methods, payment providers and communication services are configurable, so you can use the parts you need without adopting the entire ecosystem.

The interfaces are deliberately simple. The foundation takes care of functionality and infrastructure, while the design, branding and product experience are yours to build.

- Express 5 API with TypeScript, Prisma, PostgreSQL and Redis.
- Independently built React web and admin applications, an Astro website, and two mobile clients using Flutter and React Native.
- Shared OpenAPI contract and client compatibility checks.
- Cross-application browser journeys with Playwright and mobile integration tests.
- Docker Compose for local services, database migrations and repeatable example data seeding.
- Simulated providers for testing verification email, phone sign-in and saved-card payments locally.
- Configuration, customization, deployment and provider-testing guides.

## How it fits together

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/assets/readme/ecosystem-compact-dark.svg">
  <source media="(max-width: 600px)" srcset="docs/assets/readme/ecosystem-compact-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/ecosystem-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/readme/ecosystem-light.svg">
  <img src="docs/assets/readme/ecosystem-light.svg" alt="Landing links to web signup. Web, Flutter or React Native, and admin call Express. The API connects to PostgreSQL, Redis, payment providers and optional email, SMS, push and photo storage services." width="960">
</picture>

Follow a plan link from the landing site and the web app picks up the selection. The API owns the price, the payment state, and what the purchase unlocks. A customer can check their subscription in the app, and staff can look up the same account through the admin panel.

The apps build separately. The web app, both mobile clients, and the admin panel talk to the API over HTTP. The repo keeps an OpenAPI contract and tests that check what the API promises against what clients use. Browser journeys exercise flows across apps, and the mobile suites exercise each client against the API. See the [architecture guide](docs/ARCHITECTURE.md) and [integration tests](tests/integration/README.md).

## Why React Native and Flutter?

I started the Foundation just with the Flutter app years ago. Then Flutter was a better choice for me, because RN had lots of breaking changes between upgrades which was a no go for our projects. Now for many projects React Native can work better, so I decided to add both, and when starting a new project just decide what fits better, and get rid of the second one.

## Integrations

| Service | Purpose |
| --- | --- |
| Stripe | Card payments and subscriptions |
| Apple App Store & Google Play | Native mobile billing |
| Google, Apple & Facebook | Social authentication |
| Firebase | Push notifications, profile photo storage and optional Firestore lead storage |
| Mailgun | Verification and recovery emails, support notifications and optional landing form delivery |
| Twilio & Cloudflare Turnstile | SMS and browser bot verification for phone flows |
| PubNub | Real-time messaging |
| LiveKit | Audio and video calls |
| AppsFlyer | Optional mobile attribution |

Email/password registration works locally without external provider accounts. Other authentication methods, payments, email, push notifications and optional services require configuration. Feature availability varies by client.

[Configuration](docs/CONFIGURATION.md) · [Known limitations](docs/KNOWN_LIMITATIONS.md) · [Launch checklist](docs/PROJECT_LAUNCH_CHECKLIST.md)

## Run it locally

Use Node 24 (see [`.nvmrc`](.nvmrc)) and Docker with Compose. Run these commands from the repository root.

```bash
npm ci
cp apps/api/.env.example apps/api/.env
npm run services:up
npm run db:generate -w apps/api
npm run db:deploy
npm run db:seed
npm run dev:api
```

Compose starts PostgreSQL and Redis. The API example leaves Redis optional for local development. The optional seed adds example plans, products, and FAQs and can be run again without overwriting edited catalog entries. Once the API is up, open <http://localhost:3000/health>.

In a second terminal, run `cp apps/web/.env.example apps/web/.env` and `npm run dev:web`, then open <http://localhost:5174>. Create an account and try editing your profile or opening the FAQ. Open the sections below to start the other clients. For iOS or Android, choose either mobile template and leave the API running.

<details>
<summary>Start the admin panel</summary>

Create the first staff account from the root, then start the panel.

```bash
ADMIN_BOOTSTRAP_EMAIL=staff@example.com \
  ADMIN_BOOTSTRAP_PASSWORD='a long local demo password' npm run admin:create
npm run dev:admin
```

Open <http://localhost:5173>, sign in, and enroll an authenticator app. The bootstrap command works once.

</details>

<details>
<summary>Start the landing site</summary>

```bash
cp apps/landing/.env.example apps/landing/.env
npm run dev:landing
```

Open <http://localhost:4321>. The example configuration points signup links at the local web app.

</details>

<details>
<summary>Start the Flutter app</summary>

Use Flutter 3.41.6 and either an iOS simulator or an Android emulator. Leave the API running while you start Flutter.

```bash
cd apps/mobile
flutter pub get --enforce-lockfile
cp .env.example .env
flutter run --dart-define-from-file=.env
```

Android emulators use the host alias automatically. On a physical device, set `API_BASE_URL` to an address the device can reach. See the [mobile configuration guide](apps/mobile/docs/CONFIGURATION.md#api-address).

</details>

<details>
<summary>Start the React Native app</summary>

Use Expo development builds with Xcode on iOS or Android Studio on Android. On iOS, install the pinned CocoaPods toolchain first. See the [React Native setup guide](apps/mobile-react-native/README.md#start-locally) for prerequisites and commands. Leave the Foundation API running.

```bash
cp apps/mobile-react-native/.env.example apps/mobile-react-native/.env
# Choose one platform
npm run ios -w apps/mobile-react-native
npm run android -w apps/mobile-react-native
```

Choose the command for your simulator or emulator. For a physical device, use an API address the device can reach. Restart Metro with `npm run dev:mobile-react-native` after installing the development build.

</details>

To try verification email, phone sign-in, or a saved-card payment with simulated providers, use the [API sandbox](apps/api/README.md#sandbox). If a local port is taken, see [Troubleshooting](docs/TROUBLESHOOTING.md).

## 📜 Project History

Foundation originated as a private collection of reusable application templates and shared infrastructure developed to accelerate the delivery of real-world software products.

Over time, these components evolved into a connected SaaS ecosystem covering backend APIs, customer-facing web applications, administration dashboards, landing pages, and mobile applications.

| Period | Milestone |
| :--- | :--- |
| 2024 | Development of the original private templates |
| 2024–2026 | Continued development of reusable product infrastructure |
| 2026 | Consolidation, architectural improvements, and security hardening |
| December 2026 | Initial public open-source release |

Before publication, the previously separate codebases were consolidated, modernized, and prepared for independent use.

The public repository starts with a clean Git history and does not contain the historical development records of the original private repositories.

## Repository structure

| Folder | Stack and job |
| --- | --- |
| [`apps/api`](apps/api/README.md) | Express 5, TypeScript, Prisma, PostgreSQL and Redis. Owns accounts, access, and billing. |
| [`apps/web`](apps/web/README.md) | React 18 and Vite. Customer sign-up, billing, purchases, and settings. |
| [`apps/admin`](apps/admin/README.md) | React 18 and Vite. Staff accounts, user lookup, grants, and catalog management. |
| [`apps/landing`](apps/landing/README.md) | Astro and Tailwind CSS. Public pages, pricing links, and forms. |
| [`apps/mobile`](apps/mobile/README.md) | Flutter and Dart. Customer app for iOS and Android. |
| [`apps/mobile-react-native`](apps/mobile-react-native/README.md) | React Native, Expo and TypeScript. Customer app for iOS and Android. |
| [`packages/contracts`](packages/contracts/README.md) | OpenAPI and contract fixtures used by the tests. |
| [`tests/integration`](tests/integration/README.md) | Playwright browser journeys, mobile journeys, and a production-mode harness. |

## Documentation

- [Flutter setup](apps/mobile/README.md) and [React Native setup](apps/mobile-react-native/README.md) cover local builds, native providers and testing.
- [Customization](docs/CUSTOMIZATION.md) covers branding, catalog entries, and where to add your product features.
- [Configuration](docs/CONFIGURATION.md), [sessions](docs/SESSIONS.md), and [payments](apps/api/docs/PAYMENTS.md) explain what needs to agree across apps.
- [OpenAPI](packages/contracts/openapi.json) describes the HTTP API. The [contract guide](packages/contracts/README.md) explains how to update it.
- [Deployment](docs/DEPLOYMENT.md) and the [launch checklist](docs/PROJECT_LAUNCH_CHECKLIST.md) cover moving beyond localhost.
- [Provider testing](docs/PROVIDER_TESTING.md) covers sandbox and device checks. See the [changelog](CHANGELOG.md) for release changes.

## Contributing and license

See the [contribution guide](CONTRIBUTING.md) for the checks to run when changing an app, and the [security policy](SECURITY.md) for reporting a vulnerability.

You are welcome to use Foundation in commercial SaaS applications, internal tools, startups and client projects, including proprietary ones. You can host and modify it yourself. Keep the copyright and permission notice of the MIT License in copies. [Contributions](CONTRIBUTING.md#contribution-licensing) are accepted under MIT.

Foundation is licensed under the [MIT License](LICENSE). Copyright © 2026 mova.io d.o.o. Original author: Kyrylo Savytskyi. The license does not imply endorsement by [MOVA.IO d.o.o.](https://mova.io) or grant rights to its trademarks. See [third-party notices](THIRD_PARTY_NOTICES.md) and [dependency licenses](docs/THIRD_PARTY.md) for the terms that apply to third-party material.
