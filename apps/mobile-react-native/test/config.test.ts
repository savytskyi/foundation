import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("keeps ordinary notification permission when calling is disabled", async () => {
  vi.stubEnv("APP_VARIANT", "development");
  vi.stubEnv("FEATURE_CALLS", "false");
  vi.stubEnv("ENABLE_VOIP_PUSH", "true");
  vi.stubEnv("FIREBASE_ANDROID_CONFIG", "./google-services.json");
  const { default: app } = await import("../app.config");
  expect(app.android?.permissions).toContain(
    "android.permission.POST_NOTIFICATIONS",
  );
  expect(app.android?.permissions).not.toContain(
    "android.permission.USE_FULL_SCREEN_INTENT",
  );
  expect(app.ios?.infoPlist?.FoundationVoipEnabled).toBe(false);
});

it("keeps independently signed apps configurable and validates production HTTPS", async () => {
  vi.stubEnv("APP_VARIANT", "production");
  vi.stubEnv("IOS_BUNDLE_IDENTIFIER", "org.example.foundation.ios");
  vi.stubEnv("ANDROID_PACKAGE", "org.example.foundation.android");
  vi.stubEnv("API_BASE_URL", "http://api.example.com");
  await expect(import("../app.config")).rejects.toThrow(
    "Production requires HTTPS",
  );
  vi.resetModules();
  vi.stubEnv("API_BASE_URL", "https://api.example.com/foundation/v2/");
  vi.stubEnv("APP_LINK_HOST", "app.example.com");
  vi.stubEnv("ENABLE_APPLE_SIGN_IN_IOS", "");
  const { default: app } = await import("../app.config");
  expect(app.ios?.bundleIdentifier).toBe("org.example.foundation.ios");
  expect(app.android?.package).toBe("org.example.foundation.android");
  expect(app.extra?.apiOrigin).toBe("https://api.example.com/foundation/v2");
  expect(app.ios?.usesAppleSignIn).toBe(false);
  expect(app.plugins).not.toContain("expo-apple-authentication");
  expect(app.android?.intentFilters?.[0]?.data).toEqual([
    { scheme: "https", host: "app.example.com", path: "/home" },
    { scheme: "https", host: "app.example.com", pathPrefix: "/home/" },
    { scheme: "https", host: "app.example.com", pathPrefix: "/auth/" },
  ]);
});
