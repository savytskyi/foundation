# Third-party licenses

[Third-party notices](../THIRD_PARTY_NOTICES.md) covers material included in the source tree. npm, Dart,
CocoaPods and Gradle resolve additional packages from their public repositories. Use the license
from the actual resolved artifact when shipping any of that material.

| Component | Terms and distribution |
|---|---|
| PubNub Dart SDK 4.3.4 | Its [SDK license](https://pub.dev/packages/pubnub/versions/4.3.4/license) permits copying and modification for use with PubNub services and interfaces, and redistribution of unmodified copies with the copyright and license. Use or incorporation in a competing product or service is prohibited. Check the intended form of binary distribution against that grant. Account use is governed by [PubNub's service terms](https://www.pubnub.com/trust/legal/terms-and-conditions/). |
| PubNub JavaScript SDK 10.2.9 | The [locked npm package](https://registry.npmjs.org/pubnub/-/pubnub-10.2.9.tgz) includes the PubNub Software Development Kit License Agreement. It permits modification for use with PubNub services and redistribution of unmodified copies with notices. It restricts competing uses. React Native also supports API polling. |
| Sentry CLI 2.58.4, 2.58.6 and 3.4.2 | Build tooling under FSL-1.1-MIT, as shipped in [2.58.4](https://registry.npmjs.org/@sentry/cli/-/cli-2.58.4.tgz) (React Native), [2.58.6](https://registry.npmjs.org/@sentry/cli/-/cli-2.58.6.tgz) and [3.4.2](https://registry.npmjs.org/@sentry/cli/-/cli-3.4.2.tgz). The grant excludes defined competing uses, requires the terms or a link and preservation of copyright on redistribution, and adds an MIT grant two years after each version was made available. Sentry runtime SDKs have their own licenses. |
| AppsFlyer | The Dart and React Native wrappers are MIT. Flutter resolves AppsFlyerFramework 6.17.9 on iOS and af-android-sdk 6.17.6 on Android. The React Native wrapper resolves its own native SDK versions. AppsFlyer authorizes integration into covered apps under the customer's agreement. The grant limits third-party transfers and stand-alone redistribution. See the [native SDK license](https://github.com/AppsFlyerSDK/appsflyer-android-sdk/blob/master/LICENSE) and [AppsFlyer terms](https://www.appsflyer.com/legal/terms-of-use/). |
| Meta | Facebook iOS SDK 18.0.0, [Audience Network 6.16.0](https://github.com/CocoaPods/Specs/blob/master/Specs/2/1/5/FBAudienceNetwork/6.16.0/FBAudienceNetwork.podspec.json) and the [Facebook Android SDK](https://github.com/facebook/facebook-android-sdk/blob/main/LICENSE) grant royalty-free redistribution for use with Facebook services and APIs, with copyright retained and platform terms applicable. |
| Google | GoogleSignIn and the open-source Firebase Apple SDK modules use Apache-2.0. The Google and Firebase versions listed below are from Flutter. React Native resolves its own versions. Firebase Analytics and GoogleAppMeasurement 11.13.0 ship separately as prebuilt Apple pods whose locked specs carry a Google copyright notice. Preserve the artifact notices and consult the [Firebase terms](https://firebase.google.com/terms) for service use. The Android Play services Auth 21.0.0, Play Billing 7.1.1 and Firebase Analytics 22.4.0 artifacts point to the [Android SDK License Agreement](https://developer.android.com/studio/terms), which restricts SDK redistribution. Google documents [embedding Play services client libraries](https://developers.google.com/android/guides/overview) in apps. Play distribution is subject to the [Google Play agreement](https://play.google.com/about/developer-distribution-agreement.html). |
| Flutter icon fonts | Flutter supplies Material Icons (Apache-2.0). The Dart package `cupertino_icons` 1.0.8 is MIT. Preserve their notices when distributing applications that include them. |
| Native payment, media and telemetry libraries | The resolved Apple Stripe and Sentry SDKs use MIT. PostHog and Mixpanel also ship permissive licenses. WebRTC has its own BSD-style notices and third-party acknowledgements. Use the package licenses and native notices from the exact artifacts in the build. |
| Other build and runtime packages | Notable terms include libvips via sharp (LGPL-3.0-or-later), Lightning CSS and axe-core (MPL-2.0), elkjs (EPL-2.0) and caniuse-lite (CC-BY-4.0). Check which packages and native libraries actually ship in each distribution. |

## If you distribute an application

- **Mobile.** Collect the notices for the chosen Flutter or React Native dependencies and the native notices for the actual APK, AAB or IPA.
  Flutter's license registry covers Dart packages. For React Native and Expo, use the resolved npm package licenses, including the native modules selected for the build. Collect CocoaPods and Gradle notices as well, and confirm
  the provider agreements cover the intended distribution. Runtime flags can disable a feature while leaving
  the native library in the build.
- **Web, admin and landing.** Preserve licenses for browser and server bundles. The landing build includes the
  full OFL texts for the fonts it serves. Minification can strip other license comments.
- **API.** Preserve notices for dependencies and native libraries in any distributed image or bundle.

Provider accounts for OAuth, payments and stores, messaging, calls, email, analytics, crash reporting
and cloud storage are configured by the operator. Their service and store agreements apply when
the operator uses them. See [provider configuration](CONFIGURATION.md).
