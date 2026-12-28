# Foundation for React Native

Foundation’s React Native mobile template for iOS and Android phones and tablets, built with Expo. It includes sign-in, profiles, subscriptions and one-time purchases (Stripe, App Store and Google Play), support, FAQ, push notifications, and optional chat and calls. Choose React Native or [Flutter](../mobile/README.md) for your project. Both use the shared [API](../api/README.md).

## Start locally

Use Node 24, npm, and Docker Compose. For iOS, install Xcode and Ruby 3.3 with Bundler. For Android, install JDK 17, Android Studio, an SDK for API 36, and an emulator or connected device. The native minimums are iOS 15.1 and Android 7.0 (API 24).

Run from the repository root:

```sh
npm ci
cp apps/mobile-react-native/.env.example apps/mobile-react-native/.env
```

For iOS, install the pinned CocoaPods toolchain before generating and building the native project:

```sh
cd apps/mobile-react-native
bundle install
bundle exec npx expo prebuild --platform ios
```

Return to the repository root and start the [Foundation development API](../../README.md#run-it-locally). To try the app with disposable data and simulated Stripe, SMS, and email providers:

```sh
npm run test:db
npm run db:generate -w apps/api
npm run sandbox -w apps/api
```

In another terminal, launch the development build:

```sh
# Choose one platform
npm run ios -w apps/mobile-react-native
npm run android -w apps/mobile-react-native
```

The API base URL can include a reverse-proxy prefix, such as `https://api.example.com/foundation`. Use the same base for the hosted documents and configure OAuth return URLs for the corresponding deployment.

Choose the command for your platform. After installing the build, use `npm run dev:mobile-react-native` to restart Metro. Email/password registration works without provider credentials. The sandbox prints the customer credentials when it starts.

By default, the iOS simulator uses `http://localhost:3000` and the standard Android emulator uses `http://10.0.2.2:3000`. Set `API_BASE_URL` to a reachable origin for other setups. On a USB-connected Android device, use `adb reverse tcp:3000 tcp:3000` and set `API_BASE_URL=http://localhost:3000`. On an iPhone, use a reachable HTTPS development endpoint or a development server bound to the local network with matching iOS network settings.

Expo development builds include the Foundation native modules and provider SDKs. Rebuild when changing a native package, entitlement, certificate registration, URL scheme, or Firebase configuration. The native projects are generated from [app.config.ts](app.config.ts) and local modules. Run `npx expo prebuild` within this workspace to inspect them.

## Configure a deployment

| Area                                 | Configuration                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App identity and links               | Set `APP_VARIANT=production`, `IOS_BUNDLE_IDENTIFIER`, `ANDROID_PACKAGE`, `APP_NAME`, `API_BASE_URL` with HTTPS, and set `DEEP_LINK_SCHEME` and `APP_LINK_HOST` for your deployment. The default development identifier is `com.foundation.reactnative.dev` on both platforms. Keep deployment association files and signed application identifiers aligned.                                                                                                                                                                                                                                                  |
| Google                               | Register each bundle/package and Android signing fingerprint in Google Cloud. Set `GOOGLE_WEB_CLIENT_ID` to the backend’s expected audience and `GOOGLE_IOS_URL_SCHEME` to the iOS client’s reversed scheme.                                                                                                                                                                                                                                                                                                                                                                                                  |
| Apple                                | Enable `ENABLE_APPLE_SIGN_IN_IOS` and the Sign in with Apple capability for the registered iOS bundle ID. Set the API's `APPLE_APP_ID` to the registered iOS bundle ID and `APPLE_CLIENT_ID` to the Services ID when using Android sign-in. For Android, set `APPLE_SIWA_SERVICE_ID` and `APPLE_SIWA_REDIRECT_URI` to the registered service ID and API form-post URL. List your Android application ID in the API's `APPLE_ANDROID_PACKAGE_NAMES`. For a deployment running both templates, list both packages and put the Flutter package first. Flutter uses the first entry for Android callback routing. |
| Facebook                             | Register the application identifiers, Android key hashes, and iOS URL scheme in Meta. Set `FACEBOOK_APP_ID` and `FACEBOOK_CLIENT_TOKEN` in the app. Set the same app ID and the private `FACEBOOK_APP_SECRET` on the API. iOS uses Limited Login with a per-attempt nonce. Android uses a Graph access token. A shared Redis instance makes nonce consumption atomic across API instances.                                                                                                                                                                                                                    |
| Phone and email                      | Configure Twilio, Turnstile, and Mailgun on the API. Enable the API origin in Turnstile. The app uses the API’s hosted verification page. Test actual inbox and SMS delivery separately from the sandbox.                                                                                                                                                                                                                                                                                                                                                                                                     |
| Firebase push, storage and analytics | Add matching iOS and Android Firebase apps. Set `FIREBASE_IOS_CONFIG` and `FIREBASE_ANDROID_CONFIG` to the provider files, and configure Firebase Admin on the API. Register APNs with FCM for iOS. The app registers the native FCM token with Foundation. Firebase Analytics starts with collection denied.                                                                                                                                                                                                                                                                                                 |
| Chat                                 | The app polls the API by default. For real-time delivery, set `CHAT_PROVIDER=pubnub`, `PUBNUB_PUBLISH_KEY`, `PUBNUB_SUBSCRIBE_KEY` and `PUBNUB_SECRET_KEY` on the API. Keep `PUBNUB_ORIGIN` as a full HTTPS URL. The app extracts the host for the SDK and continues polling for missed messages. Configure `CHAT_DEFAULT_RECIPIENT_ID` for direct messaging.                                                                                                                                                                                                                                                 |
| Calling                              | Configure LiveKit and enable calls on the API. For iOS PushKit, enable VoIP delivery and signing on the App ID, set `ENABLE_VOIP_PUSH=true`, and configure APNs VoIP credentials on the API. Android uses FCM, the incoming call notification channel and full-screen intent when the OS permits. The API expires unanswered invites by default after 30 seconds. iOS uses the authenticated call status endpoint to reconcile native ringing UI.                                                                                                                                                             |
| Stripe                               | Set `STRIPE_PUBLISHABLE_KEY` for the same Stripe account as the API and configure its webhooks. The app passes a custom-scheme return URL for authentication. Use Stripe’s test environment before testing production configuration.                                                                                                                                                                                                                                                                                                                                                                          |
| Native billing                       | Publish sandbox products and subscriptions with identifiers matching the API catalog. Use the same signed bundle or package in provider credentials and the API. A Google Play deployment verifies purchases for one configured `GOOGLE_PLAY_PACKAGE_NAME`. Apple sign-in callback packages are independent of this value. Test Apple with sandbox accounts and Android with a signed install from a Play testing track.                                                                                                                                                                                      |
| Attribution and diagnostics          | Configure Mixpanel, PostHog, AppsFlyer, Meta or Firebase in `.env` if needed. Analytics and marketing follow separate consent choices. Sentry uses `SENTRY_DSN` independently with JS event scrubbing and reduced automatic context. Set `APPSFLYER_APPLE_APP_ID` to the numeric App Store app ID for iOS. Use a release JavaScript bundle to verify events, which are suppressed in development.                                                                                                                                                                                                             |

Serve `/.well-known/assetlinks.json` with the signed Android package and SHA-256 fingerprint, and an `apple-app-site-association` file with the Apple Team ID and bundle identifier. Limit associated paths to the mobile routes, including `/home`, `/home/*` and `/auth/*`. Deploy email-change verification pages on the backend or web client.

The five `FEATURE_*` environment variables default to enabled. Leave unused provider values empty. A build may expose routes for enabled features whose backend or store has yet to be configured.

See [provider setup](../../docs/PROVIDER_TESTING.md), [React Native device checks](DEVICE_TESTS.md), and [billing invariants](../../docs/BILLING_INVARIANTS.md) for the corresponding server and deployment expectations.

## Customize and extend

- Use [app.config.ts](app.config.ts) for identity and native setup. Use [theme.ts](src/ui/theme.ts) for semantic colors, responsive widths and layout tokens, and [components.tsx](src/ui/components.tsx) for shared typography, forms and controls.
- Add a screen under `src/features/`, then register it with the native stack in [App.tsx](src/App.tsx). Update the typed route parameters, link allowlist and relevant guard in `src/navigation/`.
- Add API operations and response schemas under `src/api/`. Use the session client for authenticated mutations and the account query hook for reads. The local account generation is part of every account query key. Follow the [shared contract](../../packages/contracts/README.md) when adding a server operation.
- Keep provider-specific behavior in `src/native/` and platform lifecycle code in `modules/`.

## Test and build

Use a normally signed simulator debug build. For a direct simulator build via `xcodebuild`, use `CODE_SIGNING_ALLOWED=YES CODE_SIGN_IDENTITY=-` for local ad hoc signing. An unsigned build can fail to read Keychain on recent simulators.

```sh
npm run lint -w apps/mobile-react-native
npm run format:check -w apps/mobile-react-native
npm run typecheck -w apps/mobile-react-native
npm run coverage -w apps/mobile-react-native
FOUNDATION_SANDBOX_URL=http://127.0.0.1:3000 npm run test:backend -w apps/mobile-react-native
```

CI runs the mounted billing tests against the integration API during coverage. Local runs skip these four tests unless both fixture URLs are set. To include them, start `npm run backend -w tests/integration` against the dedicated integration-test database. The command uses the fixture’s default ports.

```sh
FOUNDATION_PARITY_API_URL=http://127.0.0.1:3210 \
FOUNDATION_PARITY_CONTROL_URL=http://127.0.0.1:3211 \
  npm run test:components -w apps/mobile-react-native -- test/billing-ui.test.tsx
```

To run the full HTTP suite, start the sandbox with the peer as its default chat recipient and log the simulated email inbox to a temporary file:

```sh
CHAT_DEFAULT_RECIPIENT_ID=8071ba80-a42a-4bbb-ac0a-b11cc88ddaa7 \
CALL_RING_TIMEOUT_SECONDS=5 CALL_TIMEOUT_CHECK_INTERVAL_MS=250 \
  npm run sandbox -w apps/api > /tmp/foundation-rn-sandbox.log 2>&1
```

In another terminal:

```sh
npm exec -w apps/api -- tsx ../mobile-react-native/test/seed-sandbox.cjs
FOUNDATION_SANDBOX_URL=http://127.0.0.1:3000 \
FOUNDATION_CHAT_SANDBOX_URL=http://127.0.0.1:3000 \
FOUNDATION_BILLING_SANDBOX=1 \
FOUNDATION_SANDBOX_MAIL_LOG=/tmp/foundation-rn-sandbox.log \
  npm run test:backend -w apps/mobile-react-native
```

The fixture updates the isolated sandbox database, creates a chat peer, and adds a credit product. Keep both demo accounts idle during the call test. The developer sandbox can exercise call control without a media server. For local media, start LiveKit in development mode with its development keys and set `SANDBOX_LIVEKIT_URL` to an address both simulators can reach when starting the sandbox. Configure the LiveKit ICE address and ports for that route. With an Android emulator and a loopback host, forward the signaling and ICE TCP ports with `adb reverse`. Use the default 30-second ring window for manual testing.

With a development build connected to that sandbox, run `maestro test apps/mobile-react-native/.maestro/sandbox-auth.yaml` for the sign-in and account-navigation smoke flow. The [React Native workflow](../../.github/workflows/mobile-react-native.yml) also runs the HTTP journeys, exports both production JavaScript bundles and compiles iOS and Android. The coverage command runs Jest over the application entry point and every TypeScript source file in `src/`, including files that no test imports. CI requires at least 90% line, 90% statement, 85% branch, and 87% function coverage. Open `coverage/components/index.html` for line-by-line results. Vitest checks the Expo build configuration and runs the HTTP journeys when a sandbox is configured. Use the [adopter verification guide](DEVICE_TESTS.md) for testing configured integrations.

To check both production JavaScript bundles locally, run from this app's workspace:

```sh
APP_VARIANT=production API_BASE_URL=https://api.example.com IOS_BUNDLE_IDENTIFIER=org.example.foundation ANDROID_PACKAGE=org.example.foundation   npx expo export --platform ios --platform android
```

## Build for distribution

Set the production variables from [Configure a deployment](#configure-a-deployment), replace the template artwork and install the pinned iOS tools above if building for iOS. Generate the project for the chosen platform from `apps/mobile-react-native` with `bundle exec npx expo prebuild --platform ios` or `npx expo prebuild --platform android`. Supply the production environment when generating projects and building their release bundles.

- **iOS.** Open the generated workspace in Xcode, configure signing for your team and bundle identifier, then archive the Release configuration for App Store Connect.
- **Android.** Configure release signing with your upload key in the generated Android project and run `./gradlew bundleRelease` from its `android` directory. Upload the signed AAB through Play Console.

Keep private credentials outside Git. Keep reproducible native project settings in the app config or a config plugin, since prebuild can regenerate the platform directories. Run the [signed device checks](DEVICE_TESTS.md) with the actual deployment before enabling live providers.

If the development client cannot reach Metro, check its host and port and run `adb reverse tcp:8081 tcp:8081` for USB Android. If the API is unreachable, verify the address from the device and review the backend logs. For mismatched native module versions, run `npx expo install --check` from the app workspace and rebuild. Use `bundle exec pod install` in the generated iOS directory to apply the locked CocoaPods and JSON versions.
