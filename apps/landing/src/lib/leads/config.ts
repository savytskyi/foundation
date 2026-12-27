import { readEnv } from "../env";
import { isMailgunConfigured } from "../mailgun";

export const getFirebaseServiceAccountEnv = (): string => readEnv("FIREBASE_SERVICE_ACCOUNT") ?? "";

export const isFirebaseConfigured = (): boolean => Boolean(getFirebaseServiceAccountEnv());

/** Forms are only offered when a submission can reach someone. */
export const canReceiveLeads = (): boolean => isFirebaseConfigured() || isMailgunConfigured();
