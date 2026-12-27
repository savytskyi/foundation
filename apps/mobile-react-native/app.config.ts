import type { ExpoConfig } from "expo/config";

const env = process.env;
const release = env.APP_VARIANT === "production";
const bundleIdentifier =
  env.IOS_BUNDLE_IDENTIFIER ||
  (release ? "" : "com.foundation.reactnative.dev");
const androidPackage =
  env.ANDROID_PACKAGE || (release ? "" : "com.foundation.reactnative.dev");
const appName = env.APP_NAME || "Foundation";
const scheme = env.DEEP_LINK_SCHEME || "foundation-rn";
const host = env.APP_LINK_HOST?.toLowerCase();
const configuredApi = env.API_BASE_URL?.trim();
const apiUrl = configuredApi ? new URL(configuredApi) : undefined;
const apiPrefix = apiUrl?.pathname.replace(/\/+$/, "") ?? "";
const apiOrigin = apiUrl && apiUrl.origin + apiPrefix;
const calls = env.FEATURE_CALLS !== "false";
const voip = calls && env.ENABLE_VOIP_PUSH === "true";
const appleIos =
  env.ENABLE_APPLE_SIGN_IN_IOS === "true" ||
  (!release && env.ENABLE_APPLE_SIGN_IN_IOS !== "false");

if (release && (!bundleIdentifier || !androidPackage || !apiOrigin)) {
  throw new Error(
    "Production requires API_BASE_URL, IOS_BUNDLE_IDENTIFIER and ANDROID_PACKAGE.",
  );
}
if (apiUrl) {
  if (
    !/^https?:\/\//i.test(configuredApi!) ||
    (release && apiUrl.protocol !== "https:") ||
    apiUrl.username ||
    apiUrl.password ||
    /[\\?#\s]/.test(configuredApi!)
  ) {
    throw new Error(
      "API_BASE_URL must be an HTTP(S) URL without credentials, query, or fragment. Production requires HTTPS.",
    );
  }
}

const plugins: NonNullable<ExpoConfig["plugins"]> = [
  "expo-dev-client",
  ["expo-secure-store", { configureAndroidBackup: false }],
  ["./plugins/with-mobile-manifest.cjs", { calls }],
  [
    "expo-image-picker",
    {
      photosPermission:
        appName +
        " accesses your photo library to update your profile picture.",
      cameraPermission: appName + " uses the camera during video calls.",
      microphonePermission: appName + " uses the microphone during calls.",
    },
  ],
  [
    "expo-build-properties",
    {
      ios: {
        useFrameworks: "static",
        forceStaticLinking: [
          "livekit-react-native-webrtc",
          "livekit-react-native",
          "RNFBApp",
          "RNFBAnalytics",
          "RNFBMessaging",
        ],
      },
      android: { usesCleartextTraffic: !release },
    },
  ],
  ["@stripe/stripe-react-native", { enableGooglePay: false }],
  "@livekit/react-native-expo-plugin",
  "@config-plugins/react-native-webrtc",
  "expo-iap",
];
if (appleIos) plugins.push("expo-apple-authentication");
if (env.GOOGLE_IOS_URL_SCHEME) {
  plugins.push([
    "@react-native-google-signin/google-signin",
    { iosUrlScheme: env.GOOGLE_IOS_URL_SCHEME },
  ]);
}
if (env.FACEBOOK_APP_ID && env.FACEBOOK_CLIENT_TOKEN) {
  plugins.push([
    "react-native-fbsdk-next",
    {
      appID: env.FACEBOOK_APP_ID,
      clientToken: env.FACEBOOK_CLIENT_TOKEN,
      displayName: appName,
      scheme: "fb" + env.FACEBOOK_APP_ID,
      advertiserIDCollectionEnabled: false,
      autoLogAppEventsEnabled: false,
      isAutoInitEnabled: true,
    },
  ]);
}
if (env.FIREBASE_IOS_CONFIG || env.FIREBASE_ANDROID_CONFIG) {
  plugins.push(
    "@react-native-firebase/app",
    "@react-native-firebase/messaging",
  );
}

plugins.push("./plugins/with-ios-scenes.cjs");

const config: ExpoConfig = {
  name: appName,
  slug: "foundation-mobile",
  version: "0.1.0",
  icon: "./assets/icon.png",
  platforms: ["ios", "android"],
  scheme,
  userInterfaceStyle: "automatic",
  plugins,
  ios: {
    bundleIdentifier,
    supportsTablet: true,
    usesAppleSignIn: appleIos,
    entitlements: voip
      ? { "aps-environment": release ? "production" : "development" }
      : undefined,
    associatedDomains: host ? ["applinks:" + host] : [],
    googleServicesFile: env.FIREBASE_IOS_CONFIG,
    infoPlist: {
      NSMicrophoneUsageDescription:
        appName + " uses the microphone during calls.",
      NSCameraUsageDescription:
        appName + " uses the camera during video calls.",
      NSAppTransportSecurity: { NSAllowsLocalNetworking: !release },
      FIREBASE_ANALYTICS_COLLECTION_ENABLED: false,
      EXDevMenuShowFloatingActionButton: false,
      FoundationVoipEnabled: voip,
      UIBackgroundModes: [
        ...(calls ? ["audio"] : []),
        ...(voip ? ["voip"] : []),
        ...(env.FIREBASE_IOS_CONFIG ? ["remote-notification"] : []),
      ],
    },
  },
  android: {
    package: androidPackage,
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      backgroundColor: "#1445A2",
    },
    googleServicesFile: env.FIREBASE_ANDROID_CONFIG,
    permissions: [
      ...(env.FIREBASE_ANDROID_CONFIG
        ? [
            "android.permission.POST_NOTIFICATIONS",
            ...(calls ? ["android.permission.USE_FULL_SCREEN_INTENT"] : []),
          ]
        : []),
      ...(calls
        ? [
            "android.permission.CAMERA",
            "android.permission.RECORD_AUDIO",
            "android.permission.FOREGROUND_SERVICE",
            "android.permission.FOREGROUND_SERVICE_MICROPHONE",
            "android.permission.FOREGROUND_SERVICE_CAMERA",
          ]
        : []),
    ],
    intentFilters: [
      ...(host
        ? [
            {
              action: "VIEW" as const,
              autoVerify: true,
              data: [
                { scheme: "https", host, path: "/home" },
                { scheme: "https", host, pathPrefix: "/home/" },
                { scheme: "https", host, pathPrefix: "/auth/" },
              ],
              category: ["BROWSABLE", "DEFAULT"],
            },
          ]
        : []),
      ...(env.APPLE_SIWA_SERVICE_ID && env.APPLE_SIWA_REDIRECT_URI
        ? [
            {
              action: "VIEW" as const,
              data: [{ scheme: "signinwithapple", host: "callback" }],
              category: ["BROWSABLE", "DEFAULT"],
            },
          ]
        : []),
    ],
  },
  extra: {
    appName,
    scheme,
    host,
    apiOrigin,
    release,
    billing: env.FEATURE_BILLING !== "false",
    calls,
    chat: env.FEATURE_CHAT !== "false",
    phone: env.FEATURE_PHONE_LOGIN !== "false",
    actions: env.FEATURE_SAMPLE_ACTIONS !== "false",
    stripeKey: env.STRIPE_PUBLISHABLE_KEY,
    googleWebClientId: env.GOOGLE_WEB_CLIENT_ID,
    googleIos: Boolean(env.GOOGLE_IOS_URL_SCHEME),
    appleIos,
    appleServiceId: env.APPLE_SIWA_SERVICE_ID,
    appleRedirectUri: env.APPLE_SIWA_REDIRECT_URI,
    facebook: Boolean(env.FACEBOOK_APP_ID && env.FACEBOOK_CLIENT_TOKEN),
    facebookAppId: env.FACEBOOK_APP_ID,
    firebaseIos: Boolean(env.FIREBASE_IOS_CONFIG),
    firebaseAndroid: Boolean(env.FIREBASE_ANDROID_CONFIG),
    sentryDsn: env.SENTRY_DSN,
    mixpanelToken: env.MIXPANEL_TOKEN,
    mixpanelServer: env.MIXPANEL_SERVER_URL,
    posthogKey: env.POSTHOG_API_KEY,
    posthogHost: env.POSTHOG_HOST,
    appsFlyerKey: env.APPSFLYER_DEV_KEY,
    appsFlyerAppId: env.APPSFLYER_APPLE_APP_ID,
    androidPackage,
  },
};

export default config;
