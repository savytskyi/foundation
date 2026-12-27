import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import {
  applyAnalytics,
  recordLogin,
  trackCardAdded,
  trackScreen,
  trackStripePurchase,
} from "../src/native/analytics";

const mockFirebase = {
  getAnalytics: jest.fn(() => "analytics"),
  setAnalyticsCollectionEnabled: jest.fn(async () => undefined),
  resetAnalyticsData: jest.fn(async () => undefined),
  setUserId: jest.fn(async () => undefined),
  setConsent: jest.fn(async () => undefined),
  logEvent: jest.fn(async () => undefined),
  logLogin: jest.fn(async () => undefined),
  logPurchase: jest.fn(async () => undefined),
  logAddPaymentInfo: jest.fn(async () => undefined),
};
const mockMixpanel = {
  init: jest.fn(async () => undefined),
  optOutTracking: jest.fn(),
  reset: jest.fn(),
  optInTracking: jest.fn(),
  identify: jest.fn(async () => undefined),
  track: jest.fn(),
};
const mockPosthog = {
  optOut: jest.fn(async () => undefined),
  optIn: jest.fn(async () => undefined),
  reset: jest.fn(),
  identify: jest.fn(),
  capture: jest.fn(),
  screen: jest.fn(),
};
type CampaignEvent = { data?: Record<string, unknown> };
let mockInstall: (event: CampaignEvent) => void;
let mockDeepLink: (event: CampaignEvent) => void;
const mockAppsFlyer = {
  initSdk: jest.fn((_options: unknown, ready: () => void) => ready()),
  startSdk: jest.fn(),
  stop: jest.fn(),
  onInstallConversionData: jest.fn((callback: typeof mockInstall) => {
    mockInstall = callback;
  }),
  onDeepLink: jest.fn((callback: typeof mockDeepLink) => {
    mockDeepLink = callback;
  }),
  setCustomerUserId: jest.fn((_owner: string, done?: () => void) => done?.()),
  getAppsFlyerUID: jest.fn((callback: (error: null, id: string) => void) =>
    callback(null, "install-id"),
  ),
  logEvent: jest.fn(async () => undefined),
};
const mockMetaEvents = {
  setUserID: jest.fn(),
  clearUserID: jest.fn(),
  logEvent: jest.fn(),
};
const mockMetaSettings = {
  setAutoLogAppEventsEnabled: jest.fn(),
  setAdvertiserIDCollectionEnabled: jest.fn(),
};

jest.mock("@react-native-firebase/analytics", () => ({
  get getAnalytics() {
    return mockFirebase.getAnalytics;
  },
  get setAnalyticsCollectionEnabled() {
    return mockFirebase.setAnalyticsCollectionEnabled;
  },
  get resetAnalyticsData() {
    return mockFirebase.resetAnalyticsData;
  },
  get setUserId() {
    return mockFirebase.setUserId;
  },
  get setConsent() {
    return mockFirebase.setConsent;
  },
  get logEvent() {
    return mockFirebase.logEvent;
  },
  get logLogin() {
    return mockFirebase.logLogin;
  },
  get logPurchase() {
    return mockFirebase.logPurchase;
  },
  get logAddPaymentInfo() {
    return mockFirebase.logAddPaymentInfo;
  },
}));
jest.mock("mixpanel-react-native", () => ({
  Mixpanel: jest.fn(() => mockMixpanel),
}));
jest.mock("posthog-react-native", () => ({
  __esModule: true,
  default: jest.fn(() => mockPosthog),
}));
jest.mock("react-native-appsflyer", () => ({
  __esModule: true,
  get default() {
    return mockAppsFlyer;
  },
}));
jest.mock("react-native-fbsdk-next", () => ({
  Settings: mockMetaSettings,
  AppEventsLogger: mockMetaEvents,
}));
jest.mock("../src/config", () => ({
  config: {
    firebase: true,
    mixpanelToken: "fixture",
    posthogKey: "fixture",
    facebook: true,
    appsFlyerKey: "fixture",
    appsFlyerAppId: "123",
  },
}));

const denied = { analytics: false, marketing: false };
const noAttribution = () => undefined;
beforeEach(async () => {
  Object.assign(globalThis, { __DEV__: false });
  await applyAnalytics(denied, undefined, noAttribution);
  jest.clearAllMocks();
});
afterEach(() => {
  Object.assign(globalThis, { __DEV__: true });
});

test("analytics consent identifies the account and forwards login, screen and settled checkout", async () => {
  recordLogin("customer", "email");
  await applyAnalytics(
    { analytics: true, marketing: false },
    "customer",
    noAttribution,
  );
  expect(mockFirebase.setUserId).toHaveBeenCalledWith("analytics", "customer");
  expect(mockFirebase.logLogin).toHaveBeenCalledWith("analytics", {
    method: "email",
  });
  expect(mockMixpanel.identify).toHaveBeenCalledWith("customer");
  expect(mockPosthog.identify).toHaveBeenCalledWith("customer");
  await trackScreen("customer", "Home");
  await trackCardAdded("customer");
  await trackStripePurchase("customer", {
    product_id: "credits",
    currency: "JPY",
    price: 250,
  });
  expect(mockFirebase.logEvent).toHaveBeenCalledWith(
    "analytics",
    "page_view",
    expect.objectContaining({ screen: "Home" }),
  );
  expect(mockPosthog.screen).toHaveBeenCalledWith(
    "Home",
    expect.objectContaining({ screen: "Home" }),
  );
  expect(mockMixpanel.track).toHaveBeenCalledWith(
    "purchase_completed",
    expect.objectContaining({ provider: "stripe" }),
  );
  expect(mockFirebase.logAddPaymentInfo).toHaveBeenCalledWith("analytics", {
    currency: "USD",
  });
  expect(mockFirebase.logPurchase).toHaveBeenCalledWith("analytics", {
    currency: "JPY",
    value: 250,
  });
  expect(mockMetaEvents.logEvent).not.toHaveBeenCalled();
  expect(mockAppsFlyer.logEvent).not.toHaveBeenCalled();
});

test("marketing-only consent starts AppsFlyer under the owner and revocation suppresses callbacks immediately", async () => {
  const sink = jest.fn();
  await applyAnalytics({ analytics: false, marketing: true }, "customer", sink);
  expect(mockFirebase.setAnalyticsCollectionEnabled).toHaveBeenLastCalledWith(
    "analytics",
    false,
  );
  expect(mockMetaEvents.setUserID).toHaveBeenCalledWith("customer");
  expect(
    mockAppsFlyer.setCustomerUserId.mock.invocationCallOrder[0]!,
  ).toBeLessThan(mockAppsFlyer.startSdk.mock.invocationCallOrder[0]!);
  mockInstall({ data: { campaign: "welcome" } });
  mockDeepLink({ data: { media_source: "partner" } });
  expect(sink.mock.calls).toEqual([
    [{ appsflyerId: "install-id" }],
    [{ campaign: "welcome" }],
    [{ media_source: "partner" }],
  ]);
  await trackScreen("customer", "Home");
  expect(mockAppsFlyer.logEvent).toHaveBeenCalledWith(
    "screen_open",
    expect.objectContaining({ screen: "Home" }),
  );
  expect(mockFirebase.logEvent).not.toHaveBeenCalled();
  const off = applyAnalytics(denied, undefined, noAttribution);
  mockDeepLink({ data: { campaign: "late" } });
  await off;
  expect(sink).toHaveBeenCalledTimes(3);
  expect(mockAppsFlyer.stop).toHaveBeenCalledWith(true);
  expect(mockMetaEvents.clearUserID).toHaveBeenCalled();
});

test("account turnover drops queued events and one provider failure leaves the others working", async () => {
  const consent = { analytics: true, marketing: false };
  await applyAnalytics(consent, "former", noAttribution);
  const event = trackScreen("former", "PrivateRouteName");
  await applyAnalytics(consent, "next", noAttribution);
  await event;
  mockFirebase.logEvent.mockRejectedValueOnce(
    new Error("Native provider failed"),
  );
  await trackScreen("next", "Settings");
  expect(mockMixpanel.reset).toHaveBeenCalled();
  expect(mockMixpanel.track).not.toHaveBeenCalledWith(
    "screen_open",
    expect.objectContaining({ screen: "PrivateRouteName" }),
  );
  expect(mockPosthog.screen).toHaveBeenCalledWith(
    "Settings",
    expect.any(Object),
  );
});
