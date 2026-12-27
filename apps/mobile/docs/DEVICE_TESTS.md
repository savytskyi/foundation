# Tests on a simulator or emulator

`flutter test` checks the app with a fake network. `integration_test/` runs the real app with real storage against the real API,
where only Stripe, SMS and e-mail are simulated. It is not part of CI.

From the root of the repository:

```bash
npm run db:generate -w apps/api
npm run test:db
npm run sandbox -w apps/api        # keep it running, on port 3000
```

Then in `apps/mobile`, with a device ID from `flutter devices`:

```bash
DEVICE_ID="your-device-id"  # replace with an ID from flutter devices
flutter test integration_test -d "$DEVICE_ID"
```

It creates an account, moves through the app, deletes the account, and recovers from a wrong password. For the Xcode 27 simulator,
see [iOS](IOS.md).

## Restart, offline and links

A test cannot close its own app, so do these by hand with a debug build (`flutter run`, then quit it):

| Step | Android | iOS | Expected |
|---|---|---|---|
| Sign in as `customer@example.com`, close the app, open it | `adb shell am force-stop <id>` | `xcrun simctl terminate booted <id>` | Still signed in |
| Stop the sandbox, close the app, open it | | | Still signed in, with the stored name |
| Start the sandbox again, open *Profile* | | | Loads without a new sign-in, unless the sandbox database was recreated |
| Open a link with the app closed, then with it open | `adb shell am start -a android.intent.action.VIEW -d "template.deeplink://home/profile"` | `xcrun simctl openurl booted "template.deeplink://home/profile"` | The profile |

The sandbox starts with a new database each time, so old sessions end when it restarts.

For a signed launch build, also run the [shared provider checks](../../../docs/PROVIDER_TESTING.md) for the enabled integrations.
