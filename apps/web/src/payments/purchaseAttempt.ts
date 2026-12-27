import { randomId } from '../utils/randomId';
import { useMemo } from 'react';
import { ApiError } from '../api/http';
import { PaymentConfirmationError } from './stripe';

const STORAGE_KEY_PREFIX = 'template-react-app.purchase-attempts';

type Attempt = {
  requestId: string;
  createdAt: number;
  /** Known once the server answered. It lets a reloaded page ask what became of the payment. */
  purchaseId?: string;
};

type OpenPurchase = { inputs: string[]; purchaseId: string };

/**
 * Thrown when the payment itself failed. Paying again is a new purchase, so it
 * needs a new request ID.
 */
export class PaymentFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PaymentFailedError';
  }
}

export const createRequestId = randomId;

/**
 * Decides whether trying again needs a new request ID. Reusing one is always safe:
 * the server resumes or repeats that same attempt. A new one can charge twice, so
 * it is only created when this payment certainly failed, or when the server says
 * the ID itself cannot be used again. A 400, 5xx or "still processing" proves neither.
 */
export function needsNewRequestId(error: unknown): boolean {
  if (error instanceof PaymentFailedError) {
    return true;
  }

  if (error instanceof PaymentConfirmationError) {
    return error.paymentFailed;
  }

  if (!(error instanceof ApiError)) {
    return false;
  }

  return error.status === 402 || (error.code === 'REQUEST_ENDED' || error.code === 'OFFER_CHANGED');
}

function readInputs(key: string): string[] | null {
  try {
    const inputs: unknown = JSON.parse(key);
    return Array.isArray(inputs) && inputs.length > 0 && inputs.every(isIdentifier)
      && JSON.stringify(inputs) === key ? inputs : null;
  } catch {
    return null;
  }
}

function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function readAttempts(storageKey: string): { attempts: Record<string, Attempt>; damaged: boolean } {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(storageKey);
  } catch {
    return { attempts: {}, damaged: false };
  }

  const attempts = Object.create(null) as Record<string, Attempt>;
  let damaged = false;
  try {
    const stored: unknown = JSON.parse(raw ?? '{}');
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      return { attempts, damaged: true };
    }
    for (const [key, value] of Object.entries(stored)) {
      const { requestId, createdAt, purchaseId } = (value ?? {}) as Partial<Attempt>;
      if (!readInputs(key) || !isIdentifier(requestId) || typeof createdAt !== 'number'
        || !Number.isFinite(createdAt) || (purchaseId !== undefined && !isIdentifier(purchaseId))) {
        damaged = true;
        continue;
      }
      attempts[key] = { requestId, createdAt, purchaseId };
    }
  } catch {
    damaged = true;
  }
  return { attempts, damaged };
}

/**
 * Keeps one request ID per set of purchase inputs until that attempt is settled.
 * It is stored, because a reload right after paying must not turn the retry into
 * a second purchase.
 */
export function createPurchaseAttempts(kind: 'store' | 'subscription', userId: string) {
  const storageKey = `${STORAGE_KEY_PREFIX}.${kind}.${userId}`;
  const quarantineKey = `${storageKey}.needs-reconciliation`;
  let unsaved: Record<string, Attempt> | null = null; // Only used when storage is blocked or full.
  let damagedInMemory = false;

  const write = (attempts: Record<string, Attempt>) => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(attempts));
      unsaved = null;
    } catch {
      unsaved = attempts;
    }
  };
  const read = () => unsaved ?? readAttempts(storageKey).attempts;

  return {
    quarantineMalformedAttempts() {
      const { attempts, damaged } = readAttempts(storageKey);
      damagedInMemory ||= damaged;
      try {
        if (damaged && !unsaved) {
          // Keep only a marker. Malformed checkout data is never replayed.
          window.localStorage.setItem(quarantineKey, 'true');
          write(attempts);
        }
        return damagedInMemory || window.localStorage.getItem(quarantineKey) === 'true';
      } catch {
        return damagedInMemory;
      }
    },
    dismissReconciliation() {
      try {
        window.localStorage.removeItem(quarantineKey);
      } catch {
        // The current page can still dismiss the notice.
      }
      damagedInMemory = false;
    },
    storeInputs(productId: string, cardId: string) {
      // The Stripe mapping may change while this request is unresolved.
      const attempts = Object.entries(read()).sort(([, left], [, right]) => left.createdAt - right.createdAt);
      for (const [key] of attempts) {
        const inputs = readInputs(key);
        if (inputs?.length === 3 && inputs[0] === productId && inputs[2] === cardId) return inputs;
      }
    },
    requestIdFor(...inputs: string[]): string {
      const attempts = read();
      const key = JSON.stringify(inputs);
      attempts[key] ??= { requestId: createRequestId(), createdAt: Date.now() };
      write(attempts);
      return attempts[key].requestId;
    },
    rememberPurchase(purchaseId: string, ...inputs: string[]) {
      const attempts = read();
      const attempt = attempts[JSON.stringify(inputs)];
      if (attempt) {
        attempt.purchaseId = purchaseId;
        write(attempts);
      }
    },
    settle(...inputs: string[]) {
      const attempts = read();
      delete attempts[JSON.stringify(inputs)];
      write(attempts);
    },
    /** Purchases that reached the server but whose outcome this browser never saw. */
    openPurchases(): OpenPurchase[] {
      return Object.entries(read()).flatMap(([key, { purchaseId }]) => {
        const inputs = readInputs(key);
        return inputs && purchaseId ? [{ inputs, purchaseId }] : [];
      });
    },
  };
}

export type PurchaseAttempts = ReturnType<typeof createPurchaseAttempts>;

export function usePurchaseAttempts(kind: 'store' | 'subscription', userId = '') {
  return useMemo(() => createPurchaseAttempts(kind, userId), [kind, userId]);
}
