import { createHmac, randomUUID } from "node:crypto";
import { isIPv6 } from "node:net";
import { getFirebaseServiceAccountEnv } from "./leads/config";
import { getLeadStoreFirestore } from "./leads/firestore";

export interface RateLimitEntry {
  count: number;
  resetAt: number;
}

interface RateLimitWindow {
  max: number;
  windowMs: number;
}

export const FORM_RATE_LIMITS_COLLECTION = "form_rate_limits";

const MAX_MEMORY_ENTRIES = 10_000;

const memoryEntries = new Map<string, RateLimitEntry>();
const processSecret = randomUUID();

/** One IPv6 customer usually controls a whole /64 network, so count the network, not the address. */
const toClientNetwork = (address: string): string => {
  const mappedIpv4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];

  if (mappedIpv4 || !isIPv6(address)) {
    return mappedIpv4 ?? address;
  }

  const [head = "", tail] = address.toLowerCase().split("::");
  const headGroups = head.split(":").filter(Boolean);
  const tailGroups = (tail ?? "").split(":").filter(Boolean);
  const zeros = Array<string>(8 - headGroups.length - tailGroups.length).fill("0");
  return [...headGroups, ...zeros, ...tailGroups]
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(":");
};

/**
 * Keyed hash, so stored documents do not contain visitor IP addresses. A plain hash is not enough:
 * all IPv4 addresses can be hashed and compared in minutes. The key only has to be secret and equal
 * on every instance that shares the store, which the service account already is.
 */
export const toRateLimitKey = (clientAddress: string, scope: string): string =>
  createHmac("sha256", getFirebaseServiceAccountEnv() || processSecret)
    .update(`${scope}:${toClientNetwork(clientAddress)}`)
    .digest("hex");

/** Adds one attempt, or starts a new window. Stops counting once the client is over the limit. */
const countAttempt = (current: RateLimitEntry | undefined, { max, windowMs }: RateLimitWindow): RateLimitEntry => {
  const now = Date.now();

  if (!current || current.resetAt <= now) {
    return { count: 1, resetAt: now + windowMs };
  }

  return { count: Math.min(current.count, max) + 1, resetAt: current.resetAt };
};

export const countInMemory = (key: string, window: RateLimitWindow): RateLimitEntry => {
  const entry = countAttempt(memoryEntries.get(key), window);

  if (!memoryEntries.has(key) && memoryEntries.size >= MAX_MEMORY_ENTRIES) {
    const [oldestKey] = memoryEntries.keys();
    memoryEntries.delete(oldestKey as string);
  }

  memoryEntries.set(key, entry);
  return entry;
};

export const countInFirestore = async (key: string, window: RateLimitWindow): Promise<RateLimitEntry> => {
  const firestore = getLeadStoreFirestore();
  const ref = firestore.collection(FORM_RATE_LIMITS_COLLECTION).doc(key);

  return firestore.runTransaction(async (transaction) => {
    const current = (await transaction.get(ref)).data() as RateLimitEntry | undefined;
    const entry = countAttempt(current, window);

    // A blocked client changes nothing, so a flood does not cause writes.
    if (current?.count !== entry.count || current.resetAt !== entry.resetAt) {
      // `expiresAt` lets an optional Firestore TTL policy delete old documents.
      transaction.set(ref, { ...entry, expiresAt: new Date(entry.resetAt) });
    }

    return entry;
  });
};
