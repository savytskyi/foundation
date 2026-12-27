// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://template.test/?utm_source=news&gclid=click-1" }
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalyticsConfig } from "../../src/lib/analytics/config";

const posthog = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
  opt_in_capturing: vi.fn(),
  opt_out_capturing: vi.fn(),
  stopSessionRecording: vi.fn(),
}));
const sentry = vi.hoisted(() => ({ init: vi.fn() }));
vi.mock("posthog-js", () => ({ default: posthog }));
vi.mock("@sentry/browser", () => sentry);

const APP_URL = "https://app.acme.dev";
const fullConfig: AnalyticsConfig = {
  posthogKey: "phc_test",
  sentryDsn: "https://key@sentry.test/1",
  metaPixelId: "111",
  googleTagId: "G-TEST",
  linkedinPartnerId: "222",
};
const reload = vi.fn();
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const scripts = () => [...document.head.querySelectorAll("script")].map(({ src }) => new URL(src).hostname);
const appHref = () => document.querySelector<HTMLAnchorElement>("#app")?.href;

const start = async (config: AnalyticsConfig = fullConfig) => {
  vi.resetModules();
  const consent = await import("../../src/lib/analytics/consent");
  const events = await import("../../src/lib/analytics/events");
  const { startAnalyticsForPage } = await import("../../src/lib/analytics/browser");
  startAnalyticsForPage({ config, appUrl: APP_URL });
  await settle();
  return { ...consent, ...events };
};

/** Every page load gets a new window in a browser. Here, listeners of the previous test are removed. */
const registered: Array<[EventTarget, Parameters<EventTarget["addEventListener"]>]> = [];

describe("analytics and consent", () => {
  beforeEach(() => {
    registered.splice(0).forEach(([target, [type, listener, options]]) => target.removeEventListener(type, listener, options));
    for (const target of [window, document]) {
      const add = target.addEventListener.bind(target) as EventTarget["addEventListener"];
      vi.spyOn(target, "addEventListener").mockImplementation((...args: Parameters<EventTarget["addEventListener"]>) => {
        registered.push([target, args]);
        add(...args);
      });
    }

    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    delete window.gtag;
    delete window.fbq;
    delete window.dataLayer;
    document.head.innerHTML = "";
    document.body.innerHTML = `
      <a id="app" href="${APP_URL}/signup?plan=sub.monthly" data-track="plan_selected" data-track-location="card">Choose</a>
      <a id="lookalike" href="${APP_URL}.evil.test/signup">Other</a>
      <input type="hidden" data-attribution />`;
    document.querySelector("#app")?.addEventListener("click", (event) => event.preventDefault());
    // jsdom cannot reload, so the module gets a location with the same address and a fake reload.
    vi.stubGlobal("location", { href: window.location.href, search: window.location.search, hostname: "www.template.test", reload });
  });

  const expectNothingHappened = () => {
    expect(posthog.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
    expect(sentry.init).not.toHaveBeenCalled();
    expect(scripts()).toEqual([]);
    expect(appHref()).toBe(`${APP_URL}/signup?plan=sub.monthly`);
    expect(document.querySelector<HTMLInputElement>("[data-attribution]")?.value).toBe("");
    expect(sessionStorage).toHaveLength(0);
  };

  it("does nothing before the visitor chooses", async () => {
    const { track, trackLead } = await start();
    document.querySelector<HTMLElement>("#app")?.click();
    track("form_failed");
    trackLead("contact_form");
    await settle();

    expectNothingHappened();
  });

  it("does nothing after the visitor declines", async () => {
    const { saveConsent, trackLead } = await start();
    saveConsent({ analytics: false, marketing: false });
    trackLead("contact_form");
    await settle();

    expectNothingHappened();
    expect(reload).not.toHaveBeenCalled();
  });

  it("does nothing without a configured provider, even with consent", async () => {
    const { saveConsent, trackLead } = await start({});
    saveConsent({ analytics: true, marketing: true });
    trackLead("contact_form");
    await settle();

    expectNothingHappened();
  });

  it("starts only analytics with analytics consent", async () => {
    const { saveConsent, trackLead } = await start();
    saveConsent({ analytics: true, marketing: false });
    await settle();
    document.querySelector<HTMLElement>("#app")?.click();
    trackLead("contact_form");
    await settle();

    expect(posthog.init).toHaveBeenCalledWith("phc_test", expect.objectContaining({
      autocapture: false,
      disable_session_recording: true,
      mask_personal_data_properties: true,
    }));
    expect(posthog.capture.mock.calls).toEqual([
      ["$pageview", {}],
      ["plan_selected", { label: "Choose", location: "card", destination: `${APP_URL}/signup` }],
      ["lead_submitted", { form: "contact_form" }],
    ]);
    expect(sentry.init).toHaveBeenCalledTimes(1);
    expect(scripts()).toEqual([]);
    expect(appHref()).toBe(`${APP_URL}/signup?plan=sub.monthly&utm_source=news`);
    expect(document.querySelector<HTMLAnchorElement>("#lookalike")?.search).toBe("");
  });

  it("starts only marketing tags with marketing consent", async () => {
    const { saveConsent, trackLead } = await start();
    saveConsent({ analytics: false, marketing: true });
    trackLead("contact_form");
    await settle();

    expect(posthog.init).not.toHaveBeenCalled();
    expect(sentry.init).not.toHaveBeenCalled();
    expect(scripts()).toEqual(["www.googletagmanager.com", "connect.facebook.net", "snap.licdn.com"]);
    expect(appHref()).toBe(`${APP_URL}/signup?plan=sub.monthly&gclid=click-1`);
    expect(window.fbq?.queue).toEqual([["init", "111"], ["track", "PageView"], ["track", "Lead"]]);
    // Google ignores arrays in the queue. It needs the `arguments` object.
    expect(window.dataLayer?.map((entry) => Object.prototype.toString.call(entry))).toEqual(Array(4).fill("[object Arguments]"));
  });

  it("continues with a stored choice on the next page", async () => {
    const { saveConsent } = await start({});
    saveConsent({ analytics: true, marketing: false });
    await start();

    expect(posthog.capture).toHaveBeenCalledWith("$pageview", {});
  });

  it("stops, deletes stored data and reloads when consent is withdrawn", async () => {
    const { saveConsent, track, CONSENT_STORAGE_KEY } = await start();
    saveConsent({ analytics: true, marketing: true });
    await settle();
    localStorage.setItem("ph_phc_test_posthog", "{}");
    localStorage.setItem("__ph_opt_in_out_phc_test", "1");
    sessionStorage.setItem("ph_phc_test_posthog", "{}");
    localStorage.setItem("theme", "dark");
    document.cookie = "_fbp=1";
    document.cookie = "ph_phc_test_posthog=1";
    document.cookie = "session=keep";
    posthog.capture.mockClear();

    saveConsent({ analytics: false, marketing: false });
    track("form_failed");
    await settle();

    expect(posthog.opt_out_capturing).toHaveBeenCalledTimes(1);
    expect(posthog.stopSessionRecording).toHaveBeenCalledTimes(1);
    expect(posthog.capture).not.toHaveBeenCalled();
    expect(window.fbq?.queue.at(-1)).toEqual(["consent", "revoke"]);
    expect(Object.keys(localStorage).sort()).toEqual([CONSENT_STORAGE_KEY, "theme"].sort());
    expect(sessionStorage).toHaveLength(0);
    expect(document.cookie).toBe("session=keep");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("deletes what PostHog wrote while the page was closing", async () => {
    sessionStorage.setItem("ph_phc_test_posthog", "{}");
    await start();
    expect(sessionStorage).toHaveLength(0);
  });

  it("obeys a withdrawal in another tab", async () => {
    const { saveConsent, track, CONSENT_STORAGE_KEY } = await start();
    saveConsent({ analytics: true, marketing: false });
    await settle();
    posthog.capture.mockClear();

    localStorage.removeItem(CONSENT_STORAGE_KEY);
    track("form_failed");
    await settle();
    expect(posthog.capture).not.toHaveBeenCalled();

    window.dispatchEvent(new StorageEvent("storage", { key: CONSENT_STORAGE_KEY }));
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not start a library when consent was withdrawn while it was loading", async () => {
    const { saveConsent } = await start();
    saveConsent({ analytics: true, marketing: false });
    saveConsent({ analytics: false, marketing: false });
    await settle();

    expect(posthog.init).not.toHaveBeenCalled();
    expect(sentry.init).not.toHaveBeenCalled();
    expect(posthog.capture).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not send an event when consent was withdrawn just after it", async () => {
    const { saveConsent, track, CONSENT_STORAGE_KEY } = await start();
    saveConsent({ analytics: true, marketing: false });
    await settle();
    posthog.capture.mockClear();

    track("form_failed");
    localStorage.removeItem(CONSENT_STORAGE_KEY);
    await settle();

    expect(posthog.capture).not.toHaveBeenCalled();
  });

  it("drops error reports after a withdrawal", async () => {
    const { saveConsent, CONSENT_STORAGE_KEY } = await start({ sentryDsn: fullConfig.sentryDsn });
    saveConsent({ analytics: true, marketing: false });
    await settle();
    const { beforeSend } = sentry.init.mock.calls[0]?.[0] ?? {};

    expect(beforeSend({ message: "x" })).toEqual({ message: "x" });
    localStorage.removeItem(CONSENT_STORAGE_KEY);
    expect(beforeSend({ message: "x" })).toBeNull();
    expect(posthog.init).not.toHaveBeenCalled();
  });

  it("keeps the page working when a library cannot start", async () => {
    posthog.init.mockImplementationOnce(() => {
      throw new Error("blocked");
    });
    sentry.init.mockImplementationOnce(() => {
      throw new Error("blocked");
    });
    const { saveConsent } = await start();
    saveConsent({ analytics: true, marketing: false });
    await settle();
    saveConsent({ analytics: false, marketing: false });
    await settle();

    expect(posthog.capture).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ googleTagId: "G-TEST" }, "www.googletagmanager.com"],
    [{ metaPixelId: "111" }, "connect.facebook.net"],
    [{ linkedinPartnerId: "222" }, "snap.licdn.com"],
  ])("loads only the configured marketing tag %o, and stops it", async (config, host) => {
    const { saveConsent, trackLead } = await start(config);
    saveConsent({ analytics: true, marketing: true });
    trackLead("contact_form");
    expect(scripts()).toEqual([host]);

    saveConsent({ analytics: true, marketing: false });
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("hands Meta events to the real library when it has loaded", async () => {
    const { saveConsent, trackLead } = await start({ metaPixelId: "111" });
    saveConsent({ analytics: false, marketing: true });
    const callMethod = vi.fn();
    Object.assign(window.fbq ?? {}, { callMethod });
    trackLead("contact_form");

    expect(callMethod).toHaveBeenCalledWith("track", "Lead");
  });

  it("carries campaign parameters to later pages, and to a link to the app itself", async () => {
    const { saveConsent } = await start();
    saveConsent({ analytics: true, marketing: false });
    await settle();

    document.body.innerHTML = `<a id="app" href="${APP_URL}/login"></a>`;
    vi.stubGlobal("location", { href: "https://template.test/pricing", search: "", hostname: "template.test", reload });
    await start();

    expect(appHref()).toBe(`${APP_URL}/login?utm_source=news`);
  });

  it("works without campaign parameters", async () => {
    vi.stubGlobal("location", { href: "https://template.test/", search: "", hostname: "template.test", reload });
    const { saveConsent } = await start();
    saveConsent({ analytics: true, marketing: false });

    expect(appHref()).toBe(`${APP_URL}/signup?plan=sub.monthly`);
    expect(sessionStorage).toHaveLength(0);
  });

  it("ignores clicks, toggles and storage changes that it does not track", async () => {
    document.body.innerHTML = '<p id="text">Text</p><button data-track="menu_opened">Menu</button><details></details>';
    const { saveConsent } = await start();
    saveConsent({ analytics: true, marketing: false });
    await settle();
    posthog.capture.mockClear();

    document.querySelector<HTMLElement>("#text")?.click();
    document.dispatchEvent(new MouseEvent("click"));
    document.querySelector("details")?.dispatchEvent(new Event("toggle"));
    window.dispatchEvent(new StorageEvent("storage", { key: "other" }));
    document.querySelector<HTMLElement>("button")?.click();
    await settle();

    expect(posthog.capture.mock.calls).toEqual([["menu_opened", { label: "Menu", location: "", destination: "" }]]);
  });

  it("reports section views and opened questions", async () => {
    let observe: IntersectionObserverCallback = () => {};
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: IntersectionObserverCallback) {
        observe = callback;
      }
      observe() {}
      unobserve() {}
    });
    document.body.innerHTML = '<section data-track-view="pricing"></section><details data-track-toggle="faq_opened" data-track-label="Why?" open></details>';
    const { saveConsent } = await start();
    saveConsent({ analytics: true, marketing: false });
    const target = document.querySelector("section") as Element;
    observe([{ isIntersecting: false, target }, { isIntersecting: true, target }] as IntersectionObserverEntry[], { unobserve: vi.fn() } as never);
    document.querySelector("details")?.dispatchEvent(new Event("toggle"));
    await settle();

    expect(posthog.capture).toHaveBeenCalledWith("section_viewed", { section: "pricing" });
    expect(posthog.capture).toHaveBeenCalledWith("faq_opened", { label: "Why?" });
  });

  it("treats damaged, outdated or missing choices as no consent", async () => {
    const { readConsent, CONSENT_STORAGE_KEY } = await start({});

    for (const value of ["{", "null", '{"version":1,"analytics":true,"marketing":true}', '{"version":2,"analytics":"yes","marketing":true}']) {
      localStorage.setItem(CONSENT_STORAGE_KEY, value);
      expect(readConsent(), value).toBeNull();
    }
  });

  it("remembers the choice for the page when storage is blocked", async () => {
    vi.stubGlobal("location", { href: "https://template.test/", search: "?utm_source=news", hostname: "template.test", reload });
    for (const method of ["getItem", "setItem", "removeItem"] as const) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error("blocked");
      });
    }
    const { saveConsent, readConsent } = await start();
    saveConsent({ analytics: true, marketing: false });
    await settle();

    expect(readConsent()).toEqual({ analytics: true, marketing: false });
    expect(posthog.capture).toHaveBeenCalledWith("$pageview", {});

    vi.stubGlobal("location", { ...window.location, search: "" });
    saveConsent({ analytics: true, marketing: true });
    saveConsent({ analytics: false, marketing: false });
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("analytics configuration", () => {
  it("is empty without variables, and records sessions only when asked", async () => {
    const { getAnalyticsConfig } = await import("../../src/lib/analytics/env");
    const { usesAnalytics, usesMarketing } = await import("../../src/lib/analytics/config");

    expect(usesAnalytics(getAnalyticsConfig())).toBe(false);
    expect(usesMarketing(getAnalyticsConfig())).toBe(false);
    expect(getAnalyticsConfig().sessionReplay).toBe(false);

    vi.stubEnv("POSTHOG_SESSION_REPLAY_ENABLED", "true");
    vi.stubEnv("GOOGLE_TAG_ID", "G-1");
    expect(getAnalyticsConfig()).toMatchObject({ sessionReplay: true, googleTagId: "G-1" });
    expect(usesMarketing(getAnalyticsConfig())).toBe(true);
  });
});
