# Links that open the app

There are two kinds, and they lead to the same screens:

| Link | Needs |
|---|---|
| `template.deeplink://home/profile` | Nothing. Any other app can claim the same scheme, so do not put secrets in such links |
| `https://<your host>/home/profile` | A file on your website for each platform. Android calls it App Links, Apple Universal Links |

The app opens for `/home`, `/home/*` and `/auth/*`. Every other page of the website stays in the browser. Within those paths,
`lib/services/deeplink_parser.dart` lists the screens; an address outside the in-app allowlist leaves the current or pending destination alone.

To add a path, change it in all four places. `npm run test:contracts` fails if the first three differ:
`apps/web/appLinks.ts`, `android/app/src/main/AndroidManifest.xml`, `app-links/`, and the parser.

## 1. Set the host

The host of your web app, without `https://`, the same in all of them:

| File | Setting |
|---|---|
| `.env` | `APP_LINK_HOST` |
| `android/app-config.local.properties` | `appLinkHost` |
| `ios/Flutter/AppConfig.local.xcconfig` | `APP_LINK_HOST` |
| `macos/Runner/Configs/AppInfo.local.xcconfig` | `APP_LINK_HOST` |

`www.example.com` and `example.com` are different hosts. Use the one in `FRONTEND_URL` of the API, because the password reset
e-mail links there. The e-mail verification link goes to the API and opens the browser, which works without the app.

## 2. Collect the identifiers

| Value | Where |
|---|---|
| Android app ID | `applicationId` in `android/app-config.local.properties` |
| SHA-256 of the **Play signing** key | Play Console > *App integrity* > *App signing*. This is the one that users' phones check |
| SHA-256 of your debug or upload key, to test builds from your computer | `keytool -list -v -keystore ~/.android/debug.keystore -alias androiddebugkey -storepass android` |
| Apple team ID | [developer.apple.com](https://developer.apple.com/account) > *Membership details*, 10 characters |
| iOS bundle ID | `APP_BUNDLE_ID` in `ios/Flutter/AppConfig.local.xcconfig` |

At Apple also enable *Associated Domains* for the App ID. Take the debug key out again before you go live: anybody with that
key could sign an app that opens your links.

## 3. Publish the files

**With the web app of this repository**, set these when you build it, and the build writes both files to `dist/.well-known/`:

```
APP_LINK_ANDROID_APP_ID=<application ID>
APP_LINK_ANDROID_SHA256=<SHA-256>,<another SHA-256>
APP_LINK_APPLE_APP_IDS=<team ID>.<bundle ID>
```

A value in the wrong form stops the build. Without the settings no file is written.

**With another website**, fill in the two templates in `app-links/`, and publish them without `.template`:

| Template | Address |
|---|---|
| `assetlinks.template.json` | `https://<host>/.well-known/assetlinks.json` |
| `apple-app-site-association.template.json` | `https://<host>/.well-known/apple-app-site-association` (no ending) |

The server has to answer both with status 200, `Content-Type: application/json`, no redirect and no login. Three things often
go wrong:

- **The app's HTML comes back.** A single-page app answers unknown addresses with `index.html` and status 200. Serve real
  files first, and make `/.well-known/` answer 404 when a file is missing.
- **The folder is missing.** Some upload tools skip names that start with a dot.
- **The Apple file has the wrong type**, because it has no ending. For nginx:

  ```nginx
  location ^~ /.well-known/ {
    default_type application/json;
    try_files $uri =404;
  }
  ```

## 4. Check

```bash
curl -si https://<host>/.well-known/assetlinks.json
curl -si https://<host>/.well-known/apple-app-site-association
```

**Android**, with the app installed from a build whose key is in the file:

```bash
APP_ID=org.example.foundation    # replace with your application ID
APP_LINK_HOST=app.example.com    # replace with your associated host
adb shell pm verify-app-links --re-verify "$APP_ID"
sleep 20
adb shell pm get-app-links "$APP_ID"  # expected to show the host as verified
adb shell am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "https://$APP_LINK_HOST/home/profile"
```

A number such as `1024` instead of `verified` means that the file could not be read or does not match. Android then opens the
browser without any message.

**iOS**, on a real device with a signed build. Apple's servers fetch the file and can keep an old copy for a day. While
developing, set `APP_LINK_HOST = <host>?mode=developer` in `AppConfig.local.xcconfig` and switch on *Settings > Developer >
Associated Domains Development*. Remove `?mode=developer` before the release. Then send yourself the link in Notes or
Messages and tap it: an address typed into Safari never opens an app.

| Try | Expected |
|---|---|
| `/home/profile`, signed in, app closed | The profile opens |
| `/home/profile`, signed out | Sign-in, then the profile |
| The link in a password reset e-mail | The screen for a new password |
| `/billing` | The browser |

To try the screens without a website, on an emulator: `adb shell pm set-app-links --package <application ID> 1 <host>`, or use the
custom scheme: `xcrun simctl openurl booted "template.deeplink://home/profile"`.
