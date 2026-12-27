import type { PostHog } from "posthog-js";
import { ANALYTICS_PARAMS, MARKETING_PARAMS, parseAttribution, pickAttribution, type Attribution } from "../attribution";
import { usesAnalytics, usesMarketing, type AnalyticsConfig } from "./config";
import { scrubEvent } from "../sentry/scrub";
import { CONSENT_CHANGED_EVENT, CONSENT_STORAGE_KEY, readConsent, type Consent } from "./consent";
import { LEAD_EVENT, TRACK_EVENT, type EventProperties } from "./events";

type Queue = (...args: unknown[]) => void;
type MetaQueue = Queue & { queue: unknown[]; callMethod?: Queue; push?: Queue; loaded?: boolean; version?: string };

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: Queue;
    fbq?: MetaQueue;
    _fbq?: MetaQueue;
    _linkedin_partner_id?: string;
    _linkedin_data_partner_ids?: string[];
  }
}

const NO_CONSENT: Consent = { analytics: false, marketing: false };
const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com";
const ATTRIBUTION_STORAGE_KEY = "landing-template:attribution";
const ANALYTICS_KEYS = /^(__)?ph_/;
const MARKETING_COOKIES = /^(_ga|_gid|_gcl|_gac|_fbp|_fbc|li_|_li)/;

let config: AnalyticsConfig = {};
let appUrl = "";
let active: Consent = NO_CONSENT;
let posthog: Promise<PostHog> | undefined;

const data = (element: HTMLElement, name: string): string => element.dataset[name] ?? "";

/** Read again for every event, so a choice made in another tab counts at once. */
const allows = (purpose: keyof Consent): boolean => active[purpose] && readConsent()?.[purpose] === true;

const send = (name: string, properties: EventProperties = {}): void => {
  if (!posthog || !allows("analytics")) {
    return;
  }

  void posthog
    .then((client) => {
      // Consent may have been withdrawn while the library was loading.
      if (allows("analytics")) {
        client.capture(name, { ...properties });
      }
    })
    .catch(() => undefined);
};

const loadPostHog = async (key: string): Promise<PostHog> => {
  const { default: client } = await import("posthog-js");

  if (!allows("analytics")) {
    throw new Error("Analytics consent was withdrawn.");
  }

  client.init(key, {
    api_host: config.posthogHost || DEFAULT_POSTHOG_HOST,
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    disable_session_recording: !config.sessionReplay,
    disable_surveys: true,
    advanced_disable_feature_flags: true,
    // Advertising click ids belong to the marketing choice.
    mask_personal_data_properties: !active.marketing,
  });
  client.opt_in_capturing({ captureEventName: false });
  return client;
};

const loadSentry = async (dsn: string): Promise<void> => {
  const { init } = await import("@sentry/browser");

  if (allows("analytics")) {
    init({
      dsn,
      environment: import.meta.env.MODE,
      sendDefaultPii: false,
      beforeSend: (event) => (allows("analytics") ? scrubEvent(event) : null),
    });
  }
};

const loadScript = (src: string): void => {
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  document.head.append(script);
};

const loadGoogleTag = (id: string): void => {
  const dataLayer: unknown[] = [];
  window.dataLayer = dataLayer;
  // Google's script only understands the `arguments` object here, not an array.
  window.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params
    dataLayer.push(arguments);
  };
  window.gtag("consent", "default", {
    ad_storage: "granted",
    ad_user_data: "granted",
    ad_personalization: "granted",
    analytics_storage: active.analytics ? "granted" : "denied",
  });
  window.gtag("js", new Date());
  window.gtag("config", id);
  loadScript(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`);
};

const loadMetaPixel = (id: string): void => {
  const fbq = ((...args: unknown[]) => {
    if (fbq.callMethod) {
      fbq.callMethod(...args);
    } else {
      fbq.queue.push(args);
    }
  }) as MetaQueue;
  Object.assign(fbq, { queue: [], push: fbq, loaded: true, version: "2.0" });
  window.fbq = fbq;
  window._fbq = fbq;
  fbq("init", id);
  fbq("track", "PageView");
  loadScript("https://connect.facebook.net/en_US/fbevents.js");
};

const loadLinkedInTag = (id: string): void => {
  window._linkedin_partner_id = id;
  window._linkedin_data_partner_ids = [id];
  loadScript("https://snap.licdn.com/li.lms-analytics/insight.min.js");
};

const readStoredAttribution = (): Attribution => {
  try {
    return parseAttribution(window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY));
  } catch {
    return {};
  }
};

/** Campaign parameters the visitor allows us to use: from this address, or else from an earlier page. */
const getAttribution = (): Attribution => {
  const names = [...(allows("analytics") ? ANALYTICS_PARAMS : []), ...(allows("marketing") ? MARKETING_PARAMS : [])];
  const current = pickAttribution(Object.fromEntries(new URLSearchParams(window.location.search)), names);
  return Object.keys(current).length > 0 ? current : pickAttribution({ ...readStoredAttribution() }, names);
};

const applyAttribution = (): void => {
  const attribution = getAttribution();

  if (Object.keys(attribution).length === 0) {
    return;
  }

  try {
    window.sessionStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(attribution));
  } catch {
    // Storage is blocked: the parameters are then only used on this page.
  }

  for (const link of document.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    if (link.href !== appUrl && !link.href.startsWith(`${appUrl}/`)) {
      continue;
    }

    const url = new URL(link.href);
    Object.entries(attribution).forEach(([name, value]) => url.searchParams.set(name, value));
    link.href = url.href;
  }

  for (const input of document.querySelectorAll<HTMLInputElement>("input[data-attribution]")) {
    input.value = JSON.stringify(attribution);
  }
};

const deleteCookies = (pattern: RegExp): void => {
  const labels = window.location.hostname.split(".");
  const domains = ["", ...labels.map((_label, index) => `; domain=${labels.slice(index).join(".")}`)];

  for (const cookie of document.cookie.split("; ")) {
    const name = cookie.replace(/=.*/, "");

    if (pattern.test(name)) {
      domains.forEach((domain) => {
        document.cookie = `${name}=; Max-Age=0; path=/${domain}`;
      });
    }
  }
};

const deleteAnalyticsStorage = (): void => {
  try {
    for (const storage of [window.localStorage, window.sessionStorage]) {
      Object.keys(storage).filter((key) => ANALYTICS_KEYS.test(key)).forEach((key) => storage.removeItem(key));
    }
  } catch {
    // Storage is blocked, so nothing was stored.
  }
};

const deleteStoredData = (withdrawn: Consent): void => {
  if (withdrawn.analytics) {
    deleteCookies(ANALYTICS_KEYS);
    deleteAnalyticsStorage();
  }

  if (withdrawn.marketing) {
    deleteCookies(MARKETING_COOKIES);
  }

  try {
    window.sessionStorage.removeItem(ATTRIBUTION_STORAGE_KEY);
  } catch {
    // Storage is blocked, so nothing was stored.
  }
};

/**
 * Tags cannot be unloaded. Tell them to stop, delete what they stored, and load the page again
 * without them.
 */
const stopAndReload = async (withdrawn: Consent): Promise<void> => {
  if (withdrawn.analytics && posthog) {
    await posthog
      .then((client) => {
        client.stopSessionRecording();
        client.opt_out_capturing();
      })
      .catch(() => undefined);
  }

  if (withdrawn.marketing) {
    window.fbq?.("consent", "revoke");
    window.gtag?.("consent", "update", {
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "denied",
    });
  }

  deleteStoredData(withdrawn);
  window.location.reload();
};

const startAnalytics = (): void => {
  if (config.sentryDsn) {
    void loadSentry(config.sentryDsn).catch(() => undefined);
  }

  if (config.posthogKey) {
    posthog = loadPostHog(config.posthogKey);
    send("$pageview");
    observeSections();
  }
};

const startMarketing = (): void => {
  if (config.googleTagId) {
    loadGoogleTag(config.googleTagId);
  }

  if (config.metaPixelId) {
    loadMetaPixel(config.metaPixelId);
  }

  if (config.linkedinPartnerId) {
    loadLinkedInTag(config.linkedinPartnerId);
  }
};

const applyConsent = (): void => {
  const previous = active;
  const consent = readConsent() ?? NO_CONSENT;
  const withdrawn = {
    analytics: previous.analytics && !consent.analytics,
    marketing: previous.marketing && !consent.marketing,
  };

  active = consent;

  if (withdrawn.analytics || withdrawn.marketing) {
    void stopAndReload(withdrawn);
    return;
  }

  if (!consent.analytics) {
    // PostHog writes once more while the page closes after a withdrawal.
    deleteAnalyticsStorage();
  }

  applyAttribution();

  if (consent.analytics && !previous.analytics) {
    startAnalytics();
  }

  if (consent.marketing && !previous.marketing) {
    startMarketing();
  }
};

const observeSections = (): void => {
  if (typeof IntersectionObserver === "undefined") {
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (isIntersecting) {
          observer.unobserve(target);
          send("section_viewed", { section: data(target as HTMLElement, "trackView") });
        }
      }
    },
    { threshold: 0.25 },
  );

  document.querySelectorAll("[data-track-view]").forEach((section) => observer.observe(section));
};

const handleClick = (event: MouseEvent): void => {
  const element = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-track]") : null;

  if (element) {
    send(data(element, "track"), {
      label: element.textContent.replace(/\s+/g, " ").trim().slice(0, 160),
      location: data(element, "trackLocation"),
      // Without the query, so campaign and click ids are not repeated in every event.
      destination: element instanceof HTMLAnchorElement ? element.href.replace(/\?.*/, "") : "",
    });
  }
};

const handleToggle = (event: Event): void => {
  const details = event.target;

  if (details instanceof HTMLDetailsElement && details.open && details.dataset.trackToggle) {
    send(details.dataset.trackToggle, { label: data(details, "trackLabel") });
  }
};

const handleTrack = (event: Event): void => {
  const { name, properties } = (event as CustomEvent<{ name: string; properties: EventProperties }>).detail;
  send(name, properties);
};

const handleLead = (event: Event): void => {
  const { form } = (event as CustomEvent<{ form: string }>).detail;
  send("lead_submitted", { form });

  if (allows("marketing")) {
    window.gtag?.("event", "generate_lead");
    window.fbq?.("track", "Lead");
  }
};

/**
 * Starts optional tracking. Nothing is loaded, stored or sent before the visitor agrees, or when no
 * provider is configured.
 */
export const startAnalyticsForPage = (options: { config: AnalyticsConfig; appUrl: string }): void => {
  config = options.config;
  appUrl = options.appUrl;

  if (!usesAnalytics(config) && !usesMarketing(config)) {
    return;
  }

  window.addEventListener(CONSENT_CHANGED_EVENT, applyConsent);
  window.addEventListener("storage", (event) => {
    if (event.key === CONSENT_STORAGE_KEY || event.key === null) {
      applyConsent();
    }
  });
  document.addEventListener("click", handleClick, { capture: true });
  document.addEventListener("toggle", handleToggle, { capture: true });
  document.addEventListener(TRACK_EVENT, handleTrack);
  document.addEventListener(LEAD_EVENT, handleLead);
  applyConsent();
};
