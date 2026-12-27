import { cert, getApps, initializeApp, type App, type ServiceAccount } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getFirebaseServiceAccountEnv } from "./config";

interface RawServiceAccount {
  project_id?: string;
  client_email?: string;
  private_key?: string;
  projectId?: string;
  clientEmail?: string;
  privateKey?: string;
}

let firebaseApp: App | null = null;
let firestoreDb: Firestore | null = null;

const FIREBASE_CONFIG_ERROR = "Firebase Firestore is not configured. Set FIREBASE_SERVICE_ACCOUNT in your environment.";

class FirebaseConfigurationError extends Error {
  constructor(message = FIREBASE_CONFIG_ERROR) {
    super(message);
    this.name = "FirebaseConfigurationError";
  }
}

const normalizePrivateKey = (value: string): string => value.replace(/\\n/g, "\n").trim();

const pickString = (...values: unknown[]): string | undefined =>
  values.find((value): value is string => typeof value === "string");

const toServiceAccount = (value: unknown): ServiceAccount => {
  if (!value || typeof value !== "object") {
    throw new FirebaseConfigurationError();
  }

  const account = value as RawServiceAccount;
  const projectId = pickString(account.projectId, account.project_id);
  const clientEmail = pickString(account.clientEmail, account.client_email);
  const privateKey = pickString(account.privateKey, account.private_key);

  if (!projectId || !clientEmail || !privateKey) {
    throw new FirebaseConfigurationError();
  }

  return {
    projectId: projectId.trim(),
    clientEmail: clientEmail.trim(),
    privateKey: normalizePrivateKey(privateKey),
  };
};

export const parseFirebaseServiceAccount = (): ServiceAccount => {
  const rawValue = getFirebaseServiceAccountEnv();

  if (!rawValue) {
    throw new FirebaseConfigurationError();
  }

  try {
    return toServiceAccount(JSON.parse(rawValue));
  } catch (error) {
    if (isFirebaseConfigurationError(error)) {
      throw error;
    }

    throw new FirebaseConfigurationError(`${FIREBASE_CONFIG_ERROR} The value must be valid JSON.`);
  }
};

export const isFirebaseConfigurationError = (error: unknown): error is Error =>
  error instanceof FirebaseConfigurationError ||
  (error instanceof Error && error.message.startsWith(FIREBASE_CONFIG_ERROR));

export const getFirebaseApp = (): App => {
  if (firebaseApp) {
    return firebaseApp;
  }

  const existingApp = getApps()[0];

  if (existingApp) {
    firebaseApp = existingApp;
    return firebaseApp;
  }

  firebaseApp = initializeApp({
    credential: cert(parseFirebaseServiceAccount()),
  });

  return firebaseApp;
};

export const getLeadStoreFirestore = (): Firestore => {
  if (firestoreDb) {
    return firestoreDb;
  }

  firestoreDb = getFirestore(getFirebaseApp());
  return firestoreDb;
};
