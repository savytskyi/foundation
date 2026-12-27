import { beforeEach, describe, expect, it, vi } from "vitest";

const firebaseState = vi.hoisted(() => ({
  cert: vi.fn(),
  getApps: vi.fn(),
  initializeApp: vi.fn(),
  getFirestore: vi.fn(),
}));

vi.mock("firebase-admin/app", () => ({
  cert: firebaseState.cert,
  getApps: firebaseState.getApps,
  initializeApp: firebaseState.initializeApp,
}));

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: firebaseState.getFirestore,
}));

const validServiceAccount = JSON.stringify({
  projectId: "demo-project",
  clientEmail: "firebase-adminsdk@demo-project.iam.gserviceaccount.com",
  privateKey: "-----BEGIN PRIVATE KEY-----\\nabc123\\n-----END PRIVATE KEY-----",
});

const importModule = async () => {
  vi.resetModules();
  return import("../../src/lib/leads/firestore.ts");
};

describe("lead firestore", () => {
  beforeEach(() => {
    firebaseState.cert.mockReset();
    firebaseState.getApps.mockReset();
    firebaseState.initializeApp.mockReset();
    firebaseState.getFirestore.mockReset();

    firebaseState.cert.mockImplementation((serviceAccount) => ({ serviceAccount }));
    firebaseState.getApps.mockReturnValue([]);
    firebaseState.initializeApp.mockImplementation((options) => ({ name: "initialized-app", options }));
    firebaseState.getFirestore.mockImplementation((app) => ({ name: "lead-store", app }));
  });

  it("parses and normalizes firebase service account JSON", async () => {
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", JSON.stringify({
      project_id: " demo-project ",
      client_email: " firebase-adminsdk@demo-project.iam.gserviceaccount.com ",
      private_key: " line-one\\nline-two ",
    }));

    const { parseFirebaseServiceAccount } = await importModule();

    expect(parseFirebaseServiceAccount()).toEqual({
      projectId: "demo-project",
      clientEmail: "firebase-adminsdk@demo-project.iam.gserviceaccount.com",
      privateKey: "line-one\nline-two",
    });
  });

  it("throws when firebase config is missing", async () => {
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", "");

    const { parseFirebaseServiceAccount } = await importModule();

    expect(() => parseFirebaseServiceAccount()).toThrow(
      "Firebase Firestore is not configured. Set FIREBASE_SERVICE_ACCOUNT in your environment.",
    );
  });

  it("throws when firebase config JSON is not an object", async () => {
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", JSON.stringify("nope"));

    const { parseFirebaseServiceAccount } = await importModule();

    expect(() => parseFirebaseServiceAccount()).toThrow(
      "Firebase Firestore is not configured. Set FIREBASE_SERVICE_ACCOUNT in your environment.",
    );
  });

  it("throws when firebase config is missing required fields", async () => {
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", JSON.stringify({ projectId: "demo-project" }));

    const { parseFirebaseServiceAccount } = await importModule();

    expect(() => parseFirebaseServiceAccount()).toThrow(
      "Firebase Firestore is not configured. Set FIREBASE_SERVICE_ACCOUNT in your environment.",
    );
  });

  it("throws when firebase config fields are not strings", async () => {
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", JSON.stringify({
      projectId: "demo-project",
      clientEmail: "firebase-adminsdk@demo-project.iam.gserviceaccount.com",
      privateKey: 123,
    }));

    const { parseFirebaseServiceAccount } = await importModule();

    expect(() => parseFirebaseServiceAccount()).toThrow(
      "Firebase Firestore is not configured. Set FIREBASE_SERVICE_ACCOUNT in your environment.",
    );
  });

  it("throws when firebase config is invalid JSON", async () => {
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", "{");

    const { parseFirebaseServiceAccount } = await importModule();

    expect(() => parseFirebaseServiceAccount()).toThrow(
      "Firebase Firestore is not configured. Set FIREBASE_SERVICE_ACCOUNT in your environment. The value must be valid JSON.",
    );
  });

  it("reuses an existing firebase app", async () => {
    const existingApp = { name: "existing-app" };
    firebaseState.getApps.mockReturnValue([existingApp]);
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", validServiceAccount);

    const { getFirebaseApp } = await importModule();

    expect(getFirebaseApp()).toBe(existingApp);
    expect(firebaseState.initializeApp).not.toHaveBeenCalled();
  });

  it("initializes and caches the firebase app", async () => {
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", validServiceAccount);

    const { getFirebaseApp } = await importModule();
    const firstApp = getFirebaseApp();
    const secondApp = getFirebaseApp();

    expect(firstApp).toBe(secondApp);
    expect(firebaseState.cert).toHaveBeenCalledWith({
      projectId: "demo-project",
      clientEmail: "firebase-adminsdk@demo-project.iam.gserviceaccount.com",
      privateKey: "-----BEGIN PRIVATE KEY-----\nabc123\n-----END PRIVATE KEY-----",
    });
    expect(firebaseState.initializeApp).toHaveBeenCalledTimes(1);
  });

  it("initializes and caches the firestore client", async () => {
    const existingApp = { name: "existing-app" };
    const firestoreDb = { name: "lead-store-db" };
    firebaseState.getApps.mockReturnValue([existingApp]);
    firebaseState.getFirestore.mockReturnValue(firestoreDb);
    vi.stubEnv("FIREBASE_SERVICE_ACCOUNT", validServiceAccount);

    const { getLeadStoreFirestore } = await importModule();
    const firstDb = getLeadStoreFirestore();
    const secondDb = getLeadStoreFirestore();

    expect(firstDb).toBe(firestoreDb);
    expect(secondDb).toBe(firestoreDb);
    expect(firebaseState.getFirestore).toHaveBeenCalledTimes(1);
    expect(firebaseState.getFirestore).toHaveBeenCalledWith(existingApp);
  });
});
