import {
  ErrorCode,
  fetchProducts,
  finishTransaction,
  getAvailablePurchases,
  getPendingTransactionsIOS,
  initConnection,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  restorePurchases,
  type ProductOrSubscription,
  type Purchase,
} from "expo-iap";
import { Platform } from "react-native";
import { api } from "../api/operations";
import type { Plan, Product } from "../api/models";
import { config } from "../config";
import { ApiError, type SessionClient } from "../session/client";

export function storeSku(item: Plan | Product) {
  return Platform.OS === "ios" ? item.appleProductId : item.googleProductId;
}

export function googleOffer(item?: ProductOrSubscription) {
  if (item?.platform !== "android" || item.type !== "subs") return;
  return (
    item.subscriptionOffers.find(
      (offer) => !offer.id && offer.offerTokenAndroid,
    ) ?? item.subscriptionOffers.find((offer) => offer.offerTokenAndroid)
  );
}

export function nativePrice(item?: ProductOrSubscription) {
  return googleOffer(item)?.displayPrice ?? item?.displayPrice;
}

function purchaseError(error: unknown) {
  if (typeof error !== "object" || !error || !("code" in error)) return error;
  if (error.code === ErrorCode.UserCancelled)
    return new ApiError("Purchase canceled.", 0, "CANCELED");
  if (
    error.code === ErrorCode.Pending ||
    error.code === ErrorCode.DeferredPayment
  ) {
    return new ApiError(
      "The store is still processing this purchase.",
      0,
      "PENDING",
    );
  }
  return new ApiError(
    "The store could not complete the purchase. Please try again.",
    0,
    String(error.code),
  );
}

function isApple(
  purchase: Purchase,
): purchase is import("expo-iap").PurchaseIOS {
  return purchase.store === "apple";
}

function isGoogle(
  purchase: Purchase,
): purchase is import("expo-iap").PurchaseAndroid {
  return purchase.store === "google";
}

type Receipt = { purchase: Purchase; subscription: boolean; reference: string };
type Pending = {
  sku: string;
  accountToken: string;
  offerAttempt?: string;
  resolve: (purchase: Purchase) => void;
  reject: (error: unknown) => void;
};

function matchesCheckout(purchase: Purchase, checkout: Pending) {
  if (purchase.productId !== checkout.sku) return false;
  if (isApple(purchase))
    return (
      !purchase.appAccountToken ||
      purchase.appAccountToken.toLowerCase() ===
        checkout.accountToken.toLowerCase()
    );
  if (!isGoogle(purchase)) return false;
  return (
    (!purchase.obfuscatedAccountIdAndroid ||
      purchase.obfuscatedAccountIdAndroid.toLowerCase() ===
        checkout.accountToken.toLowerCase()) &&
    (!purchase.obfuscatedProfileIdAndroid ||
      purchase.obfuscatedProfileIdAndroid === checkout.offerAttempt)
  );
}

export class StorePurchases {
  private connection?: Promise<boolean>;
  private updates?: ReturnType<typeof purchaseUpdatedListener>;
  private failures?: ReturnType<typeof purchaseErrorListener>;
  private pending?: Pending;
  private queue = Promise.resolve();
  private alive = true;

  constructor(
    private client: SessionClient,
    private generation: number,
    private userId: string,
    private catalog: () => { plans: Plan[]; products: Product[] },
    private attribution: () => { attribution?: Record<string, string> },
    private onSynced: () => void,
  ) {}

  connect() {
    this.connection ??= initConnection()
      .then((connected) => {
        if (!connected || !this.alive) return false;
        this.updates = purchaseUpdatedListener(
          (purchase) => {
            if (this.pending && matchesCheckout(purchase, this.pending)) {
              this.pending.resolve(purchase);
              return;
            }
            void this.reconcile([purchase]).catch(() => undefined);
          },
          { dedupeTransactionIOS: false },
        );
        this.failures = purchaseErrorListener((error) => {
          if (!error.productId || error.productId === this.pending?.sku)
            this.pending?.reject(purchaseError(error));
        });
        return true;
      })
      .catch(() => false)
      .then((connected) => {
        if (!connected) this.connection = undefined;
        return connected;
      });
    return this.connection;
  }

  async load(items: (Plan | Product)[], subscription: boolean) {
    if (!(await this.connect())) return [];
    this.client.check(this.generation);
    const skus = [
      ...new Set(
        items.map(storeSku).filter((sku): sku is string => Boolean(sku)),
      ),
    ];
    if (!skus.length) return [];
    return (
      (await fetchProducts({ skus, type: subscription ? "subs" : "in-app" })) ??
      []
    );
  }

  async close() {
    this.alive = false;
    this.pending?.reject(new ApiError("Purchase interrupted.", 0, "PENDING"));
    this.updates?.remove();
    this.failures?.remove();
    await this.connection;
    await this.queue;
  }

  async restore(manual = false) {
    if (!(await this.connect())) {
      if (manual)
        throw new ApiError("The store is unavailable on this device.", 0);
      return;
    }
    this.client.check(this.generation);
    if (manual && Platform.OS === "ios") await restorePurchases();
    const available = await getAvailablePurchases({
      alsoPublishToEventListenerIOS: false,
      onlyIncludeActiveItemsIOS: true,
    });
    const unfinished =
      Platform.OS === "ios" ? ((await getPendingTransactionsIOS()) ?? []) : [];
    const result = await this.reconcile([...available, ...unfinished]);
    const counts = { processed: 0, pending: 0, denied: 0 };
    for (const outcome of result) counts[outcome]++;
    if (manual && counts.denied) {
      throw new ApiError(
        [
          counts.processed ? "Some purchases were restored." : "",
          "Some purchases belong to another account or could not be verified.",
          counts.pending
            ? "Other purchases are awaiting confirmation. You can try restoring again."
            : "",
        ]
          .filter(Boolean)
          .join(" "),
        0,
        "RECEIPT_DENIED",
      );
    }
    if (manual && counts.pending) {
      throw new ApiError(
        (counts.processed ? "Some purchases were restored. " : "") +
          "Some purchases are awaiting confirmation. You can try restoring again.",
        0,
        "PENDING",
      );
    }
    return counts;
  }

  async buy(
    item: Plan | Product,
    listing: ProductOrSubscription,
    subscription: boolean,
  ) {
    if (this.pending)
      throw new ApiError("A purchase is already in progress.", 0);
    if (!(await this.connect()))
      throw new ApiError("The store is unavailable on this device.", 0);
    const sku = listing.id;
    this.client.check(this.generation);
    let attemptId: string | undefined;
    if (item.offerRevision) {
      const label = nativePrice(listing);
      const attempt = await this.client.request(api.acceptOffer, {
        generation: this.generation,
        body: {
          provider: Platform.OS === "ios" ? "APPLE" : "GOOGLE",
          kind: subscription ? "SUBSCRIPTION" : "PRODUCT",
          catalogId: item.id,
          storeSku: sku,
          offerRevision: item.offerRevision,
          ...(label && /^[A-Z]{3}$/.test(listing.currency)
            ? { displayedPrice: { label, currency: listing.currency } }
            : {}),
        },
      });
      attemptId = attempt.attemptId;
    }
    if (this.pending)
      throw new ApiError("A purchase is already in progress.", 0);
    const offer = googleOffer(listing)?.offerTokenAndroid;
    if (subscription && Platform.OS === "android" && !offer)
      throw new ApiError("This Play Store offer is unavailable.", 0);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let checkout: Pending;
    const event = new Promise<Purchase>((resolve, reject) => {
      checkout = {
        sku,
        accountToken:
          Platform.OS === "ios" ? (attemptId ?? this.userId) : this.userId,
        offerAttempt: attemptId,
        resolve,
        reject,
      };
      this.pending = checkout;
      timer = setTimeout(
        () =>
          reject(
            new ApiError(
              "The store is still processing this purchase.",
              0,
              "PENDING",
            ),
          ),
        180_000,
      );
    });
    try {
      const request = {
        apple: { sku, appAccountToken: attemptId ?? this.userId },
        google: {
          skus: [sku],
          obfuscatedAccountId: this.userId,
          obfuscatedProfileId: attemptId,
        },
      };
      const launch = subscription
        ? requestPurchase({
            type: "subs",
            request: {
              ...request,
              google: {
                ...request.google,
                subscriptionOffers: offer ? [{ sku, offerToken: offer }] : [],
              },
            },
          })
        : requestPurchase({ type: "in-app", request });
      void launch.then(
        (returned) => {
          const receipt = (
            Array.isArray(returned) ? returned : returned ? [returned] : []
          ).find((purchase) => matchesCheckout(purchase, checkout));
          if (!receipt || !this.alive) return;
          if (this.pending === checkout) checkout.resolve(receipt);
        },
        (error) => {
          if (this.pending === checkout) checkout.reject(purchaseError(error));
        },
      );
      const receipt = await event;
      const result = await this.reconcile([receipt], subscription);
      if (result[0] === "denied")
        throw new ApiError(
          "This purchase belongs to another account or could not be verified.",
          0,
          "RECEIPT_DENIED",
        );
      if (result[0] !== "processed")
        throw new ApiError(
          "Purchase awaiting confirmation. You can restore it later.",
          0,
          "PENDING",
        );
    } catch (error) {
      if (error instanceof ApiError && error.code === ErrorCode.AlreadyOwned) {
        await this.restore();
        throw new ApiError(
          "The store already owns this item. Check your updated account or try restoring purchases.",
          0,
          "ALREADY_OWNED",
        );
      }
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      this.pending = undefined;
    }
  }

  private reconcile(purchases: Purchase[], targeted?: boolean) {
    const work = this.queue.then(async () => {
      if (!this.alive) return [];
      this.client.check(this.generation);
      const { plans, products } = this.catalog();
      const planSkus = new Set(plans.map(storeSku));
      const productSkus = new Set(products.map(storeSku));
      const results: ("processed" | "pending" | "denied")[] = [];
      const receipts = new Map<string, Receipt>();
      for (const purchase of purchases) {
        if (purchase.purchaseState !== "purchased") {
          results.push("pending");
          continue;
        }
        const apple = purchase.store === "apple";
        if (isGoogle(purchase)) {
          const owner = purchase.obfuscatedAccountIdAndroid;
          if (
            (owner && owner.toLowerCase() !== this.userId.toLowerCase()) ||
            (purchase.packageNameAndroid &&
              purchase.packageNameAndroid !== config.androidPackage)
          ) {
            results.push("denied");
            continue;
          }
        }
        const reference = apple
          ? purchase.transactionId
          : purchase.purchaseToken;
        const subscription = targeted ?? planSkus.has(purchase.productId);
        if (
          reference &&
          (targeted !== undefined ||
            subscription ||
            productSkus.has(purchase.productId))
        ) {
          receipts.set(reference, { purchase, subscription, reference });
        }
      }
      const all = [...receipts.values()];
      for (let offset = 0; offset < all.length; offset += 25) {
        const batch = all.slice(offset, offset + 25);
        const body = {
          isFullSync: false,
          appleSubscriptions: batch
            .filter(
              (receipt) =>
                receipt.subscription && receipt.purchase.store === "apple",
            )
            .map(appleReceipt),
          appleProducts: batch
            .filter(
              (receipt) =>
                !receipt.subscription && receipt.purchase.store === "apple",
            )
            .map(appleReceipt),
          googleSubscriptions: batch
            .filter(
              (receipt) =>
                receipt.subscription && receipt.purchase.store === "google",
            )
            .map(googleReceipt),
          googleProducts: batch
            .filter(
              (receipt) =>
                !receipt.subscription && receipt.purchase.store === "google",
            )
            .map(googleReceipt),
          ...this.attribution(),
        };
        const { iapSync } = await this.client.request(api.syncPurchases, {
          generation: this.generation,
          body,
        });
        this.client.check(this.generation);
        for (const { purchase, reference } of batch) {
          const apple = purchase.store === "apple";
          const processed = (
            apple ? iapSync.appleTransactionIds : iapSync.googlePurchaseTokens
          ).includes(reference);
          const failure = iapSync.failures.find(
            (entry) =>
              entry.reference === reference &&
              entry.provider.toUpperCase() === (apple ? "APPLE" : "GOOGLE"),
          );
          if (apple && (processed || failure?.code === "INVALID")) {
            await finishTransaction({ purchase }).catch(() => undefined);
            this.client.check(this.generation);
          }
          results.push(
            processed
              ? "processed"
              : failure && !failure.retryable
                ? "denied"
                : "pending",
          );
        }
      }
      if (all.length) this.onSynced();
      return results;
    });
    this.queue = work.then(
      () => undefined,
      () => undefined,
    );
    return work;
  }
}

function appleReceipt({ purchase, reference }: Receipt) {
  if (!isApple(purchase)) throw new Error("Expected an App Store transaction");
  return {
    transactionId: reference,
    productId: purchase.productId,
    originalTransactionId:
      purchase.originalTransactionIdentifierIOS ?? undefined,
    appAccountToken: purchase.appAccountToken ?? undefined,
  };
}

function googleReceipt({ purchase, reference }: Receipt) {
  if (!isGoogle(purchase)) throw new Error("Expected a Play Store purchase");
  return {
    purchaseToken: reference,
    productId: purchase.productId,
    packageName: config.androidPackage,
  };
}
