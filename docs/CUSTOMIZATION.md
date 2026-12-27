# Customize the starter

Make these changes before publishing a product. Each app owns its settings; there is no generated global brand file.
Keep the public client values and the API values in sync using [Configuration](CONFIGURATION.md).

| Change | Edit here |
|---|---|
| Product name | `apps/web/.env` → `VITE_APP_NAME`; `apps/admin/.env` → `VITE_APP_NAME`; `apps/landing/src/content/site.json` → `name` and `company.name`; `apps/mobile/.env` → `APP_NAME` plus the native display names below; `apps/api/.env` → `APP_NAME` for email and `ADMIN_MFA_ISSUER` for authenticator apps |
| Logo and colors | Replace the `public/favicon.svg` files in web, admin and landing; set `logo` in landing `site.json` if its path changes. Set colors in `apps/web/src/styles.css`, `apps/admin/src/styles.css`, `apps/landing/src/styles/global.css`, and `apps/mobile/lib/config/theme.dart`. Email button colors live in `apps/api/src/services/emailService.ts`. Replace the mobile icons listed in [mobile configuration](../apps/mobile/docs/CONFIGURATION.md#renaming). |
| Public domains and API URL | Set API `BACKEND_URL`, `FRONTEND_URL`, `ADMIN_FRONTEND_URL`; web and admin `VITE_API_BASE_URL`; landing `SITE_URL`, `PUBLIC_APP_URL`; mobile `API_BASE_URL` and `APP_LINK_HOST`. The web, admin and API must share a site in production for refresh cookies. See [Sessions](SESSIONS.md). |
| Email sender | Set API `MAILGUN_DOMAIN`, `MAILGUN_API_KEY`, `MAILGUN_FROM` and `ADMIN_EMAIL`. Landing forms have their own `MAILGUN_*`, `EMAIL_CAPTURE_TO` and `ALERTS_TO` settings. Without Mailgun, local account creation still works. |
| Flutter identifiers | Set Android `applicationId` and `appName` in `apps/mobile/android/app-config.local.properties`; iOS `APP_BUNDLE_ID` and `APP_DISPLAY_NAME` in `apps/mobile/ios/Flutter/AppConfig.local.xcconfig`; macOS in `apps/mobile/macos/Runner/Configs/AppInfo.local.xcconfig`. Match `DEEP_LINK_SCHEME` and `APP_LINK_HOST` in Dart and native settings. See [Android](../apps/mobile/docs/ANDROID.md) and [iOS](../apps/mobile/docs/IOS.md). |
| Plans and product prices | Edit the API catalogue through the admin panel after MFA. Change `apps/landing/src/content/pricing.json` to show the same prices and IDs. The demo seed uses `apps/api/src/scripts/demo-catalog.json` and preserves existing catalog edits. For a production fixed-price build, run the build with `LANDING_CATALOG_FILE` set to an absolute path to a JSON snapshot of the intended release catalog. |
| Billing provider | Set Stripe test keys in the API and web/mobile client settings, then a webhook secret. App Store and Google Play require store-specific IDs, signing material and developer accounts. See [Payments](../apps/api/docs/PAYMENTS.md) and [mobile payments](../apps/mobile/docs/PAYMENTS.md). |
| Paid product effects | Configure `metadata.purchaseEffect` on new offerings. See the [downstream feature example](../apps/api/docs/PAYMENTS.md#one-time-purchase-effects). |
| Optional integrations | Leave the related keys empty to keep them off. The switches and credentials are listed in each app's `.env.example`, [Configuration](CONFIGURATION.md), and [mobile services](../apps/mobile/docs/SERVICES.md). |

For React Native app identifiers and branding, set `IOS_BUNDLE_IDENTIFIER`, `ANDROID_PACKAGE`, `APP_NAME`, `DEEP_LINK_SCHEME` and `APP_LINK_HOST` before generating native projects. See the [React Native customization guide](../apps/mobile-react-native/README.md#customize-and-extend) for themes, screens and native integrations.

The Flutter web target also has a name and icons in `apps/mobile/web/index.html`, `web/manifest.json` and `web/icons`.
The admin panel uses a text wordmark and a favicon; its name comes from `VITE_APP_NAME` and its colors from `src/styles.css`.
Check colors for readable contrast after rebranding.

After changing settings, run `npm run test:contracts`, the relevant app's build, and the journeys in
[integration test guide](../tests/integration/README.md). Client settings are compiled into builds; redeploy them after a change.
## Account provisioning

Use a database default for a scalar that every account needs. Create a feature-specific record on first use when the
feature can provision it at its own boundary. Email, verified phone and social sign-in have distinct identity checks
and no shared provisioning work beyond creating the user today. If a new invariant must hold when every account is
created, use one transaction-aware function for the account insert and required records. Call it only after each path
has established identity. Keep existing-account sign-in and linking separate, and exercise each creation path with
the same provisioning assertions.
