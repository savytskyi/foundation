# Configuration

Settings live in three places, because native projects cannot read Dart settings.

| File | Tracked | Holds |
|---|---|---|
| `.env` | no | Dart settings, passed with `--dart-define-from-file=.env` |
| `android/app-config.properties` | yes | Android app id, name, link host, Facebook id |
| `ios/Flutter/AppConfig.xcconfig`, `macos/Runner/Configs/AppInfo.xcconfig` | yes | The same for Apple |

Put your own native values in the `.local` files next to the tracked ones (`app-config.local.properties`,
`AppConfig.local.xcconfig`, `AppInfo.local.xcconfig`). Git ignores them and they win. If your repository is private you can
also just edit the tracked files.

Everything in these files can be read out of the finished app. Secret keys belong on the server.

## API address

| Build | `API_BASE_URL` empty | set |
|---|---|---|
| Debug, profile | `http://localhost:3000`, on Android `http://10.0.2.2:3000` | any http(s) address |
| Release | **does not compile** | must be `https://`, otherwise the app stops at start |

A real device cannot reach `localhost`: use your computer's address, such as `http://192.168.1.5:3000`.

If a release build ends with an `IntegerDivisionByZeroException` in `app_config.dart`, `API_BASE_URL` is missing. That is
deliberate: a build must not send passwords to a server nobody chose.

```bash
flutter build appbundle --release --dart-define-from-file=.env.production
```

## Settings in `.env`

`.env.example` lists all of them. These must agree with something else:

| Setting | Must match |
|---|---|
| `APP_LINK_HOST` | `appLinkHost` (Android), `APP_LINK_HOST` (Apple), and the files on that website, see below |
| `DEEP_LINK_SCHEME` | `deepLinkScheme` (Android), `DEEP_LINK_SCHEME` (Apple) |
| `GOOGLE_WEB_CLIENT_ID` | `GOOGLE_CLIENT_ID_WEB` of the API |
| `APPLE_SIWA_SERVICE_ID` | `APPLE_CLIENT_ID` of the API |
| `FACEBOOK_APP_ID` | the native ids and `FACEBOOK_APP_ID` of the API |
| `STRIPE_PUBLISHABLE_KEY` | the same Stripe account and mode as the API |

## Optional features

| Setting | Off means |
|---|---|
| `FEATURE_CHAT=false` | No chat tab, route or polling |
| `FEATURE_CALLS=false` | No call buttons, route or handling of incoming calls |
| `FEATURE_PHONE_LOGIN=false` | E-mail and social login only |
| `FEATURE_SAMPLE_ACTIONS=false` | Hide sample Actions navigation |
| `FEATURE_BILLING=false` | Hide billing navigation and skip purchase initialization |

To remove a feature from the code, delete:

- Calls: `services/call_service.dart`, `screens/call/`, `repositories/call_repository.dart`, the call models,
  the packages `livekit_client`, `flutter_callkit_incoming` and `permission_handler`, the PushKit code in
  `ios/Runner/AppDelegate.swift`, the `audio` and `voip` background modes, and the microphone, camera and foreground
  service permissions.
- Chat: `screens/chat/`, `repositories/chat_repository.dart`, the chat models and the package `pubnub`.
- Analytics: `services/appsflyer_bridge*.dart`, its calls in `utils/app_analytics.dart`, and the packages `appsflyer_sdk`,
  `facebook_app_events` and `mixpanel_flutter`. Without keys they send nothing, but they are still part of the app.
- Facebook sign-in: its button in `widgets/auth/social_login_buttons.dart` and the package `flutter_facebook_auth`.

The analyzer then lists the remaining references.

Remove the permissions even if you only switch calls off: the stores ask why an app needs them.

## Links that open the app

`template.deeplink://auth/verify-email?token=…` works without a server. `https://` links also need two files on your website.
See [App links](APP_LINKS.md).

## Renaming

1. App id and name: the native files above, `APP_NAME` in `.env`, and `web/index.html` and `web/manifest.json`.
2. Icons: `ios/Runner/Assets.xcassets`, `android/app/src/main/res/mipmap-*`, `macos/Runner/Assets.xcassets`, `web/icons`.
3. Desktop: `linux/CMakeLists.txt`, `windows/runner/Runner.rc`.

The Dart package name `flutter_app` and the Kotlin namespace `com.example.saas` are internal and can stay.
