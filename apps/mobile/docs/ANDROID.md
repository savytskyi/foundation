# Android

You need JDK 17 to 23. With a newer one the build stops with nothing but its version number, such as `25.0.4`. Choose another
with `flutter config --jdk-dir <path>`. Setting `JAVA_HOME` alone may not be enough, as Flutter can prefer the JDK of Android Studio.

## App id and links

Copy the lines you need from `android/app-config.properties` into `android/app-config.local.properties`:

```properties
applicationId=com.yourcompany.app
appName=Your App
appLinkHost=app.yourcompany.com
```

For `https://` links your website also needs a file: [App links](APP_LINKS.md).

The app id cannot be changed after the first upload to Google Play. Android 7 (API 24) or newer is required.

## Firebase

Push while the app is closed needs `android/app/google-services.json` from your Firebase project. Git ignores it, and the
build works without it. The app id in it must be the one above, or the build stops with "No matching client found".

## Signing

1. Create an upload key and keep it **outside** the repository, with a backup:

   ```bash
   keytool -genkey -v -keystore ~/keys/upload-keystore.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload
   ```

2. Create `android/key.properties` (ignored by Git):

   ```properties
   storePassword=…
   keyPassword=…
   keyAlias=upload
   storeFile=/absolute/path/to/upload-keystore.jks
   ```

3. Build:

   ```bash
   flutter build appbundle --release --dart-define-from-file=.env.production
   ```

Without `key.properties` the build prints a warning and is unsigned: useful to check that it compiles, but it cannot be
installed or uploaded.

Use Play App Signing. Google then holds the real signing key, and a lost or leaked upload key can be replaced in Play Console
under *Setup > App integrity*.

## Certificates other services ask for

Google login, Facebook login and app links need the SHA fingerprints of **every** key that signs the app: your debug key, the
upload key, and the Play signing key from *Setup > App integrity*. A login that works in debug and fails from the store is
almost always a missing Play signing fingerprint.

## Notes

- `allowBackup` is off: the session is encrypted with a key that stays on the device, so a restored copy would be unreadable.
- Debug builds may load `http://` pages in the in-app browser, for a backend on your computer. Release builds may not.
