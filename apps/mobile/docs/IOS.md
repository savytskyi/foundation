# iOS and macOS

## Bundle id and links

Create `ios/Flutter/AppConfig.local.xcconfig` (ignored by Git):

```
APP_BUNDLE_ID = com.yourcompany.app
APP_DISPLAY_NAME = Your App
APP_DEVELOPMENT_TEAM = ABCDE12345
APP_LINK_HOST = app.yourcompany.com
```

`ios/Flutter/AppConfig.xcconfig` lists all settings. For macOS, do the same in
`macos/Runner/Configs/AppInfo.local.xcconfig`; the bundle id is called `PRODUCT_BUNDLE_IDENTIFIER` there.

Set these in the files, not in Xcode's *Signing & Capabilities*, which would write them into the tracked project.
In an xcconfig file `//` starts a comment, so do not enter URLs.

iOS 15 or newer is required. After changing packages run `pod install --repo-update` in `ios/` if CocoaPods complains.

**Xcode 27:** `flutter build ios --simulator` with Flutter 3.41 ends with "does not contain architectures arm64 x86_64", because
Xcode's `lipo` changed. On an Apple silicon Mac, build for one architecture:

```bash
FLUTTER_XCODE_ARCHS=arm64 FLUTTER_XCODE_ONLY_ACTIVE_ARCH=YES flutter build ios --simulator
```

The same two variables work for `flutter test integration_test`. Builds for devices are not affected.

The iOS launch images are in `ios/Runner/Assets.xcassets/LaunchImage.imageset`. Replace them with your app artwork in Xcode.

## Capabilities

Enable these for the App ID at [developer.apple.com](https://developer.apple.com/account/resources/identifiers). The
entitlements are already in the project.

| Capability | For |
|---|---|
| Sign in with Apple | Apple login. App Review requires it next to other social logins |
| Push Notifications | Push and calls |
| Associated Domains | `https://` links that open the app |
| In-App Purchase | Store purchases (on by default) |

A free Apple account cannot use most of these. To run on your own phone with one, remove them from
`ios/Runner/Runner.entitlements`. The simulator needs neither a team nor capabilities.

macOS always needs a team: Sign in with Apple, app links and the keychain are restricted there.

## Release

```bash
flutter build ipa --release --dart-define-from-file=.env.production
```

Upload the result with Transporter or Xcode. In App Store Connect also set up purchases ([Payments](PAYMENTS.md)) and the
privacy form: the app sends account data to your API, and events to whichever analytics services you configured.

## Calls

Incoming calls use PushKit and CallKit. Your API needs an APNs key (`APNS_VOIP_*`). VoIP pushes only work on a real device.
