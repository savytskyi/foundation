import { describe, expect, it, vi } from "vitest";

const importModule = async () => {
  vi.resetModules();
  return import("../../src/lib/leads/config.ts");
};

describe("lead config", () => {
  it("trims the firebase service account env value", async () => {
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", "  {\"projectId\":\"demo-project\"}  ");

    const { getFirebaseServiceAccountEnv, isFirebaseConfigured } = await importModule();

    expect(getFirebaseServiceAccountEnv()).toBe('{"projectId":"demo-project"}');
    expect(isFirebaseConfigured()).toBe(true);
  });

  it("treats blank firebase config as unavailable", async () => {
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", "   ");

    const { getFirebaseServiceAccountEnv, isFirebaseConfigured } = await importModule();

    expect(getFirebaseServiceAccountEnv()).toBe("");
    expect(isFirebaseConfigured()).toBe(false);
  });

  it("treats a missing firebase config as unavailable", async () => {
    vi.unstubAllEnvs();

    const { getFirebaseServiceAccountEnv, isFirebaseConfigured } = await importModule();

    expect(getFirebaseServiceAccountEnv()).toBe("");
    expect(isFirebaseConfigured()).toBe(false);
  });
});
