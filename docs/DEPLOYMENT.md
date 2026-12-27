# Deployment

Each application is deployed on its own. Run npm commands from the repository root, which contains the lockfile.
The API needs its runtime dependencies. The landing build uses the Astro Vercel adapter.

| Application | Build | Deploy |
|---|---|---|
| API | `npm ci -w apps/api && npm run build -w apps/api` | Node process: `npm start -w apps/api` |
| Web | `npm ci -w apps/web && npm run build -w apps/web` | Static files in `apps/web/dist` |
| Admin | `npm ci -w apps/admin && npm run build -w apps/admin` | Static files in `apps/admin/dist` |
| Landing | `npm ci -w apps/landing && npm run build -w apps/landing` | Vercel, with `apps/landing` as root directory |
| Flutter | `flutter build ipa --release --dart-define-from-file=.env.production` or `flutter build appbundle --release --dart-define-from-file=.env.production` in `apps/mobile`, with signing configured | App Store, Google Play |
| React Native | Generate the Expo native projects and configure distribution signing in Xcode and Gradle. See the [React Native build guide](../apps/mobile-react-native/README.md#build-for-distribution). | App Store, Google Play |

## Order

1. **PostgreSQL and Redis.** Both are required in production.
2. **API.** Set the variables listed in [apps/api/docs/DEPLOYMENT.md](../apps/api/docs/DEPLOYMENT.md), then run
   `npm run db:deploy -w apps/api` against the production database before you start the new version. The API refuses to start
   with example secrets, and lists everything that is wrong.
3. **Catalog and first admin.** Create the admin as in the [README](../apps/api/README.md#first-admin), then remove the bootstrap
   variables. Create the production catalog in the panel. Use the explicit `npm run db:seed` for local or demo environments.
4. **Web and admin**, built with `VITE_API_BASE_URL` set to the public address of the API.
5. **Landing page**, with `SITE_URL` and `PUBLIC_APP_URL`. For fixed-price offers, set `LANDING_CATALOG_FILE` to an
   absolute path to the intended catalog snapshot. See [release pricing checks](../apps/landing/README.md#release-pricing-and-link-checks).
6. **Mobile app.** Choose Flutter or React Native, set the production `API_BASE_URL`, then configure app identifiers, signing and optional providers for the chosen template.

Rehearse future database changes using [backup and recovery](../apps/api/docs/BACKUP_AND_RECOVERY.md). Complete the [project launch checklist](PROJECT_LAUNCH_CHECKLIST.md) with the actual deployment and providers
before opening the project to customers.

## Addresses

Use subdomains of one domain, for example `example.com`, `app.example.com`, `admin.example.com` and `api.example.com`. The web app
and the admin panel lose their session on every reload if they do not share a domain with the API; see [Sessions](SESSIONS.md).

## Hosting notes

- **Static sites:** unknown paths return `index.html`, but missing files under `/assets/` return 404. Send the security headers
  from the [web](../apps/web/README.md#deploy-it) and [admin](../apps/admin/README.md#deployment) READMEs.
- **Hosts that build with Nixpacks** find the versions for the panel in `apps/admin/nixpacks.toml`.
- **Billing reconciliation:** Schedule `node dist/scripts/reconcileBilling.js 7` from `apps/api` in the compiled API
  environment when billing is enabled. Alert on failures. Confirm the database and provider account before running it
  because reconciliation can cancel renewal after a full current-period refund.
- **Backups:** [apps/api/docs/BACKUP_AND_RECOVERY.md](../apps/api/docs/BACKUP_AND_RECOVERY.md).
- **Mobile releases:** Flutter [Android](../apps/mobile/docs/ANDROID.md) and [iOS and macOS](../apps/mobile/docs/IOS.md), or [React Native](../apps/mobile-react-native/README.md#build-for-distribution).

`npm run test:production` runs the compiled API with Redis and HTTPS on separate subdomains, and is a good last check.

## CI

Each application has a path-filtered workflow. Integration and Secrets run for every pull request and for pushes
to `main`. Use the unfiltered jobs `contracts`, `journeys`, `mobile-journeys` and `scan` as required pull request checks.

Before a release, verify API, Web, Admin, Landing page, Flutter, React Native, Integration and Secrets on the release commit.
Use workflow dispatch when a path filter skips a workflow.
[GitHub Actions workflow dispatch](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_dispatch)

Hosted checks use locked installs, PostgreSQL, Chromium and production HTTPS smoke checks. The [Flutter workflow](../.github/workflows/mobile.yml) runs formatting, analysis, Flutter tests and iOS, Android and web builds. Integration runs the Dart API journeys. The [React Native workflow](../.github/workflows/mobile-react-native.yml) runs lint, formatting, types, app coverage, sandbox HTTP journeys, production bundle exports and native compilation on iOS and Android. Use staging credentials and signed devices for [provider verification](PROVIDER_TESTING.md).
