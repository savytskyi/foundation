# Services

All are optional. A feature without its settings is hidden or skipped.

## Firebase (push, analytics)

1. Create a Firebase project and add an Android and an Apple app with your ids.
2. Copy the values from the console (*Project settings > Your apps*) into the `FIREBASE_*` settings in `.env`. These ids are
   public; restrict the API keys to your apps in Google Cloud.
3. Android: save `google-services.json` to `android/app/`. Apple needs no plist file, as the settings come from `.env`.
4. Apple: upload an APNs key under *Cloud Messaging*.
5. API: `FIREBASE_CREDENTIALS_PATH` with a service account. That file **is** secret and never belongs in this repository.

`flutterfire configure` is not needed. It would write your ids into tracked files.

## Google login

1. In Google Cloud, *APIs & Services > Credentials*, create OAuth clients: one **Web**, one **iOS** (bundle id) and one
   **Android** per signing certificate (app id and SHA-1).
2. Set `GOOGLE_WEB_CLIENT_ID` in the Dart defines. Android uses it as the server client ID. Flutter web uses it to initialize Google Identity Services.
3. Apple: `GOOGLE_APPLE_CLIENT_ID` and `GOOGLE_REVERSED_CLIENT_ID` in the xcconfig files.
4. API: `GOOGLE_CLIENT_ID_WEB`, `GOOGLE_CLIENT_ID_IOS`, `GOOGLE_CLIENT_ID_ANDROID`.

For Flutter web, add the app's exact origin to **Authorized JavaScript origins** on the Web OAuth client, including the port
for localhost. For example, use `flutter run -d chrome --web-port=8080 --dart-define-from-file=.env` and authorize
`http://localhost:8080`. Set the API's `GOOGLE_CLIENT_ID_WEB` to the same client ID. The Google-rendered button returns an
ID token that the app sends to the API's existing Google login endpoint. The app never needs a client secret.

Local automated tests simulate Google's credential callback. A live check needs a configured Web OAuth client, an
authorized origin and a Google test account. Follow the [provider test checklist](../../../docs/PROVIDER_TESTING.md#google-sign-in).

## Apple login

Enable the Sign in with Apple capability on iOS and macOS and set `APPLE_APP_ID` (your bundle ID) in the API. Flutter shows Apple sign-in once the API confirms that the appropriate flow is configured. For Android, set the API’s `APPLE_ANDROID_PACKAGE_NAMES` to the Flutter application ID. If the API also serves React Native, list the Flutter ID first for callback routing. The Play billing package is configured separately.

Android and web use Apple's web page:

1. Create a *Services ID*, enable Sign in with Apple, and add your API's domain and the return URL
   `https://<your API>/api/auth/apple/callback`.
2. `.env`: `APPLE_SIWA_SERVICE_ID` and `APPLE_SIWA_REDIRECT_URI`. API: `APPLE_CLIENT_ID`.

Apple receives the SHA-256 of a random nonce and the API receives the nonce itself, so a stolen token cannot be reused.

## Facebook login

1. Create an app at [developers.facebook.com](https://developers.facebook.com) with Facebook Login. Add both platforms, and
   for Android the key hashes.
2. Set the app id in `.env`, `app-config.local.properties` and `AppConfig.local.xcconfig`, and the client token in the two
   native files.
3. API: `FACEBOOK_APP_ID` and `FACEBOOK_APP_SECRET`.

Login works without any privacy choice. With an app id, `AppAnalytics` can also send events to Facebook, but only after the user
agrees to marketing (see below). The SDK's own automatic events are off.

## Phone login

Needs Twilio Verify and Cloudflare Turnstile **in the API**. The app shows the API's Turnstile page and has no key of its own.
If the API has none, set `FEATURE_PHONE_LOGIN=false`.

## Chat and calls

The API decides: `CHAT_PROVIDER` (`simple` polls, `pubnub` is real time) and `CALLS_ENABLED` with LiveKit. The app asks for
the configuration at runtime and holds no keys.

## Analytics and error reports

`SENTRY_DSN`, `POSTHOG_*`, `MIXPANEL_*`, `APPSFLYER_*`. Use separate keys, or none, for development.

**Sentry** is for running the service and does not wait for consent. It gets errors only: no user, no session tracking, tracing,
screenshots or replay. `lib/utils/sentry_options.dart` removes URL queries, one-time tokens, e-mail addresses and phone numbers
first. Crashes inside native code are sent by the native SDK and do not pass that filter.

**Everything else is off until the user agrees** under *Settings > Privacy choices*, which is also linked on the sign-in screen.
The entry only appears when at least one of these tools is configured; without any, the app collects no campaign data either.

| Choice | Covers |
|---|---|
| Analytics | PostHog, Mixpanel, Firebase Analytics, random visitor and session ids, landing paths, `utm_*` |
| Marketing | Facebook App Events, AppsFlyer, ad-click ids (`gclid`, `fbclid`, `msclkid`), the ad signals of Firebase |

- Before a choice nothing is stored, started or sent. A link that opened the app is kept in memory only.
- The tools get the user id, never a name, e-mail address or phone number.
- The choice belongs to the user who made it and is saved to their account (`PUT /api/users/consent`). A different user on the
  same device starts with their own. `lib/services/consent_service.dart` has the rules for when device and account differ.
- Turning a choice off stops the tools and deletes the ids on the device. Data that a provider already has must be deleted there.
- Firebase Analytics is also off in `AndroidManifest.xml` and both `Info.plist` files; the consent turns it on at runtime.
- On the web, PostHog and Mixpanel need their script in `web/index.html`. If you add one, load it with capturing opted out.

There is no dialog at the first start. Whether you need one, and what your privacy policy has to say, depends on your tools and
the law that applies to you.
