import Constants from "expo-constants";
import { Platform } from "react-native";

type PublicConfig = {
  appName: string;
  scheme: string;
  host?: string;
  apiOrigin?: string;
  release: boolean;
  billing: boolean;
  chat: boolean;
  calls: boolean;
  phone: boolean;
  actions: boolean;
  stripeKey?: string;
  googleWebClientId?: string;
  googleIos: boolean;
  appleIos: boolean;
  appleServiceId?: string;
  appleRedirectUri?: string;
  facebook: boolean;
  facebookAppId?: string;
  firebaseIos: boolean;
  firebaseAndroid: boolean;
  sentryDsn?: string;
  mixpanelToken?: string;
  mixpanelServer?: string;
  posthogKey?: string;
  posthogHost?: string;
  appsFlyerKey?: string;
  appsFlyerAppId?: string;
  androidPackage: string;
};

const extra = Constants.expoConfig?.extra as PublicConfig | undefined;
if (
  !extra?.scheme ||
  (!__DEV__ && !extra.apiOrigin?.toLowerCase().startsWith("https://"))
) {
  throw new Error("Configure API_BASE_URL before running a release build.");
}

export const config = {
  ...extra,
  origin:
    extra.apiOrigin?.replace(/\/$/, "") ??
    (Platform.OS === "android"
      ? "http://10.0.2.2:3000"
      : "http://localhost:3000"),
  firebase: Platform.OS === "ios" ? extra.firebaseIos : extra.firebaseAndroid,
};
export const privacyAvailable = Boolean(
  config.firebase ||
  config.mixpanelToken ||
  config.posthogKey ||
  config.facebook ||
  config.appsFlyerKey,
);
