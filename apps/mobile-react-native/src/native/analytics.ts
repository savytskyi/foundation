import {
  getAnalytics,
  logAddPaymentInfo,
  resetAnalyticsData,
  setAnalyticsCollectionEnabled,
  setConsent,
  setUserId,
  logEvent,
  logLogin,
  logPurchase,
} from "@react-native-firebase/analytics";
import { Mixpanel } from "mixpanel-react-native";
import PostHog from "posthog-react-native";
import appsFlyer from "react-native-appsflyer";
import { Platform } from "react-native";
import type { Consent } from "../api/models";
import { config } from "../config";
import { metaSdk } from "./meta";

let mixpanel: Mixpanel | undefined;
let posthog: PostHog | undefined;
let appsFlyerInitialized = false;
let appsFlyerStarted = false;
let attributionSink: ((data: Record<string, unknown>) => void) | undefined;
let meta: typeof import("react-native-fbsdk-next") | undefined;
let analyticsOwner: string | undefined;
let current: Consent = { analytics: false, marketing: false };
let queue = Promise.resolve();
let revision = 0;
let appsFlyerListening = false;
let pendingLogin: { owner: string; method: string } | undefined;

function whenCurrent(owner: string | undefined, send: () => Promise<unknown>) {
  const requested = revision;
  return queue
    .then(() => {
      if (requested === revision && analyticsOwner === owner) return send();
    })
    .catch(() => undefined);
}

async function allProviders(...send: Array<() => unknown>) {
  await Promise.allSettled(send.map(async (fn) => fn()));
}

export function applyAnalytics(
  choice: Consent,
  owner: string | undefined,
  receiveAttribution: (data: Record<string, unknown>) => void,
) {
  const requested = ++revision;
  const isCurrent = () => requested === revision;
  // Stop forwarding events immediately while native providers finish applying consent.
  current = { analytics: false, marketing: false };
  attributionSink = undefined;
  queue = queue
    .catch(() => undefined)
    .then(async () => {
      if (!isCurrent()) return;
      const changedOwner = analyticsOwner !== owner;
      await allProviders(
        async () => {
          if (!config.firebase) return;
          const analytics = getAnalytics();
          await setAnalyticsCollectionEnabled(analytics, false);
          if (analyticsOwner && (changedOwner || !choice.analytics))
            await resetAnalyticsData(analytics);
          await setUserId(analytics, choice.analytics ? (owner ?? null) : null);
          await setConsent(analytics, {
            analytics_storage: choice.analytics,
            ad_storage: choice.marketing,
            ad_user_data: choice.marketing,
            ad_personalization: choice.marketing,
          });
          if (choice.analytics && isCurrent())
            await setAnalyticsCollectionEnabled(analytics, true);
        },
        async () => {
          if (choice.analytics && config.mixpanelToken && !mixpanel) {
            const sdk = new Mixpanel(config.mixpanelToken, false);
            await sdk.init(true, {}, config.mixpanelServer);
            mixpanel = sdk;
          }
          if (!mixpanel) return;
          mixpanel.optOutTracking();
          if (changedOwner || !choice.analytics) mixpanel.reset();
          if (choice.analytics && isCurrent()) {
            mixpanel.optInTracking();
            if (owner) await mixpanel.identify(owner);
          }
        },
        async () => {
          if (choice.analytics && config.posthogKey && !posthog) {
            posthog = new PostHog(config.posthogKey, {
              host: config.posthogHost,
              defaultOptIn: false,
              captureAppLifecycleEvents: false,
              enableSessionReplay: false,
              preloadFeatureFlags: false,
            });
          }
          if (!posthog) return;
          await posthog.optOut();
          if (changedOwner || !choice.analytics) posthog.reset();
          if (choice.analytics && isCurrent()) {
            await posthog.optIn();
            if (owner) posthog.identify(owner);
          }
        },
        async () => {
          if (!config.facebook || (!choice.marketing && !meta)) return;
          meta ??= metaSdk();
          const { Settings, AppEventsLogger } = meta;
          Settings.setAutoLogAppEventsEnabled(choice.marketing);
          // iOS Limited Login and app events do not need the advertising identifier.
          Settings.setAdvertiserIDCollectionEnabled(
            choice.marketing && Platform.OS === "android",
          );
          if (owner && choice.marketing) AppEventsLogger.setUserID(owner);
          else AppEventsLogger.clearUserID();
        },
        async () => {
          if (appsFlyerStarted && (changedOwner || !choice.marketing)) {
            appsFlyer.stop(true);
            appsFlyer.setCustomerUserId("");
          }
          if (
            !choice.marketing ||
            !config.appsFlyerKey ||
            (Platform.OS === "ios" && !config.appsFlyerAppId)
          )
            return;
          if (!appsFlyerListening) {
            appsFlyer.onInstallConversionData((event) => {
              if (event.data) attributionSink?.(event.data);
            });
            appsFlyer.onDeepLink((event) => {
              if (event.data) attributionSink?.(event.data);
            });
            appsFlyerListening = true;
          }
          if (!appsFlyerInitialized) {
            await new Promise<void>((resolve, reject) =>
              appsFlyer.initSdk(
                {
                  devKey: config.appsFlyerKey!,
                  appId: config.appsFlyerAppId,
                  manualStart: true,
                  onInstallConversionDataListener: true,
                  onDeepLinkListener: true,
                },
                () => resolve(),
                reject,
              ),
            );
            appsFlyerInitialized = true;
          }
          if (!isCurrent()) return;
          await new Promise<void>((resolve) =>
            appsFlyer.setCustomerUserId(owner ?? "", () => resolve()),
          );
          if (!isCurrent()) return;
          attributionSink = receiveAttribution;
          appsFlyer.stop(false);
          if (!appsFlyerStarted) {
            appsFlyer.startSdk();
            appsFlyerStarted = true;
          }
          appsFlyer.getAppsFlyerUID((error, uid) => {
            if (!error && isCurrent()) attributionSink?.({ appsflyerId: uid });
          });
        },
      );
      analyticsOwner = owner;
      if (!isCurrent()) return;
      current = choice;
      if (pendingLogin?.owner === owner && pendingLogin) {
        const { method } = pendingLogin;
        pendingLogin = undefined;
        if (!__DEV__)
          await allProviders(
            () =>
              choice.analytics &&
              config.firebase &&
              logLogin(getAnalytics(), { method }),
            () => captureEvent("login_success", { auth_method: method }),
          );
      }
    });
  return queue;
}

export function recordLogin(owner: string, method: string) {
  pendingLogin = { owner, method };
}

type AnalyticsProperties = Record<string, string | number | boolean>;

async function captureEvent(name: string, properties: AnalyticsProperties) {
  const event = { ...properties, platform: Platform.OS };
  const { analytics, marketing } = current;
  await allProviders(
    () =>
      analytics &&
      config.firebase &&
      logEvent(
        getAnalytics(),
        name === "screen_open" ? "page_view" : name,
        event,
      ),
    () => analytics && mixpanel?.track(name, event),
    () =>
      analytics &&
      (name === "screen_open"
        ? posthog?.screen(String(properties.screen), event)
        : posthog?.capture(name, event)),
    () =>
      marketing &&
      meta?.AppEventsLogger.logEvent(
        name,
        Object.fromEntries(
          Object.entries(event).map(([key, value]) => [
            key,
            typeof value === "boolean" ? Number(value) : value,
          ]),
        ),
      ),
    () => marketing && appsFlyerStarted && appsFlyer.logEvent(name, event),
  );
}

export function trackScreen(owner: string | undefined, screen: string) {
  if (__DEV__) return;
  return whenCurrent(owner, () => captureEvent("screen_open", { screen }));
}

export function trackCardAdded(owner: string) {
  if (__DEV__) return;
  return whenCurrent(owner, async () => {
    if (current.analytics && config.firebase)
      await logAddPaymentInfo(getAnalytics(), { currency: "USD" });
  });
}

export function trackStripePurchase(
  owner: string,
  details: AnalyticsProperties & {
    product_id: string;
    currency: string;
    price: number;
  },
) {
  if (__DEV__) return;
  return whenCurrent(owner, () =>
    allProviders(
      () =>
        captureEvent("purchase_completed", { ...details, provider: "stripe" }),
      () =>
        current.analytics &&
        config.firebase &&
        logEvent(getAnalytics(), "ads_conversion_Purchase_1", {
          product_id: details.product_id,
          provider: "stripe",
        }),
      () =>
        current.analytics &&
        config.firebase &&
        logPurchase(getAnalytics(), {
          currency: details.currency,
          value: details.price,
        }),
    ),
  );
}
