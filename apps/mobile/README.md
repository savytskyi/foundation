# Foundation for Flutter

Foundation’s Flutter mobile template for iOS and Android phones and tablets. It includes sign-in, profiles, subscriptions and one-time purchases (Stripe, App Store and Google Play), support, FAQ, push notifications, and optional chat and calls. Choose Flutter or [React Native](../mobile-react-native/README.md) for your project. Both use the shared [API](../api/README.md).

## Start locally

Start the [Foundation API](../../README.md#run-it-locally). Install Flutter 3.41.6 (pinned in [`.fvmrc`](.fvmrc)) and use Xcode for iOS or Android Studio and JDK 17 for Android. See the [API address guide](docs/CONFIGURATION.md#api-address) for emulator and physical-device settings.

```bash
# Start the API on port 3000 first, see the quick start in the root README. Then, in this folder:
flutter pub get --enforce-lockfile
cp .env.example .env
flutter run --dart-define-from-file=.env
```

The default API supports email/password sign-in, profile, support and FAQ. Chat uses API polling by default. Calls need a configured LiveKit server. Social login, push and analytics are off until their keys are set, and analytics also until the user agrees;
adding a card or a 3-D Secure payment needs a Stripe key.

## Documentation

| | |
|---|---|
| [Configuration](docs/CONFIGURATION.md) | All settings, optional features, renaming the app |
| [Android](docs/ANDROID.md) | App id, links, signing, release |
| [iOS and macOS](docs/IOS.md) | Bundle id, capabilities, signing, release |
| [Services](docs/SERVICES.md) | Firebase, Google, Apple, Facebook, phone login, analytics |
| [Payments](docs/PAYMENTS.md) | Stripe, App Store and Google Play |
| [App links](docs/APP_LINKS.md) | `https://` links that open the app |
| [Device tests](docs/DEVICE_TESTS.md) | The app on a simulator or emulator against the real API |
| [Known limitations](../../docs/KNOWN_LIMITATIONS.md) | What was not verified, and known gaps |

## Platforms

| Platform | State |
|---|---|
| iOS, Android | Main targets |
| macOS | Secondary target. Requires Apple development configuration. Push call handling is unavailable |
| Web | Builds and signs in. No store purchases, push or phone login; `apps/web` is the full web app |
| Linux, Windows | Projects exist, never verified. No push, purchases or social login |

## Code

```
lib/
  blocs/         state of each feature: events in, states out
  repositories/  what the blocs call; talk to the API and the stores
  services/      API client, session storage, purchases, push, calls, links
  models/        parsed API objects
  screens/, widgets/
  config/        build settings, routes, theme
```

- Widgets talk to blocs, blocs to repositories, repositories to services.
- Repositories read answers with `expectList` and `expectMap`. An unexpected answer is an error, never an empty list.
- After every `await`, a bloc checks that the user is still signed in before it emits. `test/blocs/account_isolation_test.dart` shows how.
- The server decides what a user has paid for (`isEntitled`). Never compute it in the app.
- [packages/contracts](../../packages/contracts/README.md) lists the requests the API accepts;
  `test/contract_test.dart` checks the app against it.

## Test and build

```bash
flutter pub get --enforce-lockfile
dart format --output=none --set-exit-if-changed lib test
dart analyze --fatal-infos
flutter test
flutter test --coverage
# Start the API sandbox with PORT=3100 before running this check
flutter test test/sandbox_test.dart --dart-define=SANDBOX_URL=http://localhost:3100
# test/ecosystem_test.dart is started by `npm run test:journeys:mobile` in the root folder
dart run build_runner build --delete-conflicting-outputs   # after changing a mocked class
```

The [Flutter workflow](../../.github/workflows/mobile.yml) runs formatting, analysis, unit and widget tests, and iOS, Android and web builds. The [integration workflow](../../.github/workflows/integration.yml) runs the Dart API journeys. Coverage output is `coverage/lcov.info`. For store builds, use the [iOS signing and build instructions](docs/IOS.md) or the [Android signing and build instructions](docs/ANDROID.md). Verify configured integrations on signed devices using the [provider guide](../../docs/PROVIDER_TESTING.md).
