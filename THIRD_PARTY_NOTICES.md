# Third-party notices

These notices identify third-party material checked into this repository. For dependencies downloaded during a build,
see [Third-party licenses](docs/THIRD_PARTY.md).

## Flutter project template

The native projects in `apps/mobile/android`, `ios`, `linux`, `macos`, `windows` and `web`, and the default app icons in them, were
created by `flutter create` and then changed. The default launcher icons are template placeholders.
Flutter and the related logo are trademarks of Google LLC. This project has no Google affiliation or endorsement.
Replace the placeholder icons with your own branding before distributing your app. See the [Flutter brand guidelines](https://docs.flutter.dev/brand).

```text
Copyright 2014 The Flutter Authors. All rights reserved.

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

    * Redistributions of source code must retain the above copyright
      notice, this list of conditions and the following disclaimer.
    * Redistributions in binary form must reproduce the above
      copyright notice, this list of conditions and the following
      disclaimer in the documentation and/or other materials provided
      with the distribution.
    * Neither the name of Google Inc. nor the names of its
      contributors may be used to endorse or promote products derived
      from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## Prisma

The TypeScript files in `apps/api/src/generated/prisma` are generated from this project's schema and
incorporate Prisma Client generator templates. Copyright Prisma Data, Inc. and contributors.
See the [Prisma upstream license](https://github.com/prisma/prisma/blob/7.10.1/LICENSE)
and the included [Apache License 2.0](licenses/Apache-2.0.txt).

## Sign in with Google

The unmodified light icon buttons in `apps/mobile/assets/images/google_signin_*.png` are from
[Google's pre-approved Android + Web and iOS artwork](https://developers.google.com/static/identity/images/signin-assets.zip).
The app uses these assets on native platforms and renders the Google Identity Services button on Flutter web.
Google owns the marks. Use the images for Google sign-in under the
[Sign in with Google branding guidelines](https://developers.google.com/identity/branding-guidelines).

## React Native and Expo template

The React Native launcher images under `apps/mobile-react-native/assets` are Foundation placeholder artwork.
React Native, Expo modules and native SDKs carry their own notices. Use the locked npm dependencies and the dependencies resolved by the generated iOS and Android projects to collect notices for an app distribution. See [dependency licenses](docs/THIRD_PARTY.md).

## Landing fonts

The landing build serves Manrope, Bricolage Grotesque, and Lilita One from Fontsource packages.
Their copyright notices and SIL Open Font License 1.1 texts ship with the site under
[apps/landing/public/licenses](apps/landing/public/licenses).
