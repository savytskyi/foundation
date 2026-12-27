import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import * as store from "expo-iap";
import { Platform } from "react-native";
import type { Product, Plan } from "../src/api/models";
import { api } from "../src/api/operations";
import { StorePurchases } from "../src/native/purchases";
import { SessionClient } from "../src/session/client";

jest.mock("../src/config", () => ({
  config: { androidPackage: "com.foundation.reactnative.dev" },
}));
jest.mock("expo-iap", () => ({
  initConnection: jest.fn(async () => true),
  fetchProducts: jest.fn(),
  getAvailablePurchases: jest.fn(),
  getPendingTransactionsIOS: jest.fn(async () => []),
  finishTransaction: jest.fn(async () => undefined),
  purchaseUpdatedListener: jest.fn(() => ({ remove: jest.fn() })),
  purchaseErrorListener: jest.fn(() => ({ remove: jest.fn() })),
  requestPurchase: jest.fn(),
  restorePurchases: jest.fn(),
  ErrorCode: {
    UserCancelled: "user-cancelled",
    Pending: "pending",
    DeferredPayment: "deferred-payment",
    AlreadyOwned: "already-owned",
  },
}));

const initialPlatform = Platform.OS;

const user = {
  id: "c791216e-fb20-4720-b8ec-a4b328285f15",
  name: "Customer",
  emailVerified: true,
};
const offer = { id: "9f609471-6332-48ca-9c2e-90cf847a29ff" };
const catalogProduct: Product = {
  id: "credits",
  name: "Credits",
  priceCents: 99,
  currency: "USD",
  offerRevision: 1,
  appleProductId: "credits",
  googleProductId: "credits",
  isConsumable: true,
  isOwned: false,
  value: 10,
};
const listing: store.ProductIOS = {
  id: "credits",
  title: "Credits",
  description: "",
  displayNameIOS: "Credits",
  displayPrice: "$0.99",
  currency: "USD",
  platform: "ios",
  type: "in-app",
  typeIOS: "consumable",
  isFamilyShareableIOS: false,
  jsonRepresentationIOS: "{}",
};
const receipt: store.PurchaseIOS = {
  id: "1001",
  transactionId: "1001",
  productId: "credits",
  store: "apple",
  platform: "ios",
  purchaseState: "purchased",
  isAutoRenewing: false,
  quantity: 1,
  transactionDate: 1,
  appAccountToken: offer.id,
};

let purchases: StorePurchases;
let client: SessionClient;
let backend: ReturnType<
  typeof jest.fn<(url: string, init?: RequestInit) => Promise<Response>>
>;
let verification: {
  processed: string[];
  google?: string[];
  failures: {
    provider: string;
    reference: string;
    code: string;
    retryable: boolean;
  }[];
};

beforeEach(async () => {
  jest.clearAllMocks();
  verification = { processed: ["1001"], failures: [] };
  backend = jest.fn(async (url: string) => {
    if (url.endsWith(api.acceptOffer.path))
      return Response.json({ attemptId: offer.id });
    if (url.endsWith(api.syncPurchases.path))
      return Response.json({
        subscriptions: [],
        iapSync: {
          appleTransactionIds: verification.processed,
          googlePurchaseTokens: verification.google,
          failures: verification.failures,
        },
      });
    throw new Error("Unexpected URL");
  });
  client = new SessionClient(
    "https://foundation.example",
    { read: async () => null, write: async () => undefined },
    backend,
  );
  await client.signIn({ user, access: "access", refresh: "refresh" }, 0);
  purchases = new StorePurchases(
    client,
    1,
    user.id,
    () => ({ plans: [] as Plan[], products: [catalogProduct] }),
    () => ({}),
    () => undefined,
  );
});

afterEach(async () => {
  await purchases.close();
  Platform.OS = initialPlatform;
});

test("passes the accepted offer to StoreKit and finishes a server-verified transaction", async () => {
  jest.mocked(store.requestPurchase).mockResolvedValue(receipt);
  await purchases.buy(catalogProduct, listing, false);
  expect(store.requestPurchase).toHaveBeenCalledWith(
    expect.objectContaining({
      request: expect.objectContaining({
        apple: { sku: "credits", appAccountToken: offer.id },
      }),
    }),
  );
  expect(backend.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    api.acceptOffer.path,
    api.syncPurchases.path,
  ]);
  const sent = JSON.parse(String(backend.mock.calls[1]?.[1]?.body));
  expect(sent).toMatchObject({
    isFullSync: false,
    appleProducts: [
      {
        transactionId: "1001",
        productId: "credits",
        appAccountToken: offer.id,
      },
    ],
  });
  expect(store.finishTransaction).toHaveBeenCalledWith({ purchase: receipt });
});

test("retains a pending or wrong-owner receipt without finishing it", async () => {
  verification = {
    processed: [],
    failures: [
      {
        provider: "APPLE",
        reference: "1001",
        code: "OWNERSHIP_CONFLICT",
        retryable: false,
      },
    ],
  };
  jest.mocked(store.requestPurchase).mockResolvedValue(receipt);
  await expect(
    purchases.buy(catalogProduct, listing, false),
  ).rejects.toMatchObject({ code: "RECEIPT_DENIED" });
  expect(store.finishTransaction).not.toHaveBeenCalled();
  jest
    .mocked(store.requestPurchase)
    .mockResolvedValue({ ...receipt, purchaseState: "pending" });
  await expect(
    purchases.buy(catalogProduct, listing, false),
  ).rejects.toMatchObject({ code: "PENDING" });
  expect(store.finishTransaction).not.toHaveBeenCalled();
});

test("does not submit a delayed purchase to a newly signed in account", async () => {
  let complete!: (purchase: store.Purchase) => void;
  jest.mocked(store.requestPurchase).mockImplementation(
    () =>
      new Promise((resolve) => {
        complete = resolve;
      }),
  );
  const outcome = purchases.buy(catalogProduct, listing, false);
  const rejected = expect(outcome).rejects.toMatchObject({
    code: "ACCOUNT_CHANGED",
  });
  while (!complete) await new Promise((resolve) => setTimeout(resolve, 0));
  await client.retire(1);
  await client.signIn(
    { user: { ...user, id: "another" }, access: "other", refresh: "other" },
    2,
  );
  complete(receipt);
  await rejected;
  expect(backend.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    api.acceptOffer.path,
  ]);
  expect(store.finishTransaction).not.toHaveBeenCalled();
});

test("late native return from a canceled checkout cannot resolve the next checkout", async () => {
  let resolveFirst!: (purchase: store.Purchase) => void;
  let resolveSecond!: (purchase: store.Purchase) => void;
  jest
    .mocked(store.requestPurchase)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFirst = resolve;
      }),
    )
    .mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSecond = resolve;
      }),
    );
  await purchases.connect();
  const nativeError = jest
    .mocked(store.purchaseErrorListener)
    .mock.calls.at(-1)?.[0];
  const first = purchases.buy(catalogProduct, listing, false);
  await waitForLaunchCount(1);
  nativeError?.({
    name: "PurchaseError",
    code: store.ErrorCode.UserCancelled,
    message: "Canceled",
  });
  await expect(first).rejects.toMatchObject({ code: "CANCELED" });

  const second = purchases.buy(catalogProduct, listing, false);
  await waitForLaunchCount(2);
  resolveFirst(receipt);
  await new Promise((resolve) => setImmediate(resolve));
  expect(
    backend.mock.calls.filter(([url]) => url.endsWith(api.syncPurchases.path)),
  ).toHaveLength(0);

  resolveSecond(receipt);
  await second;
  expect(store.finishTransaction).toHaveBeenCalledTimes(1);
});

async function waitForLaunchCount(count: number) {
  for (let turn = 0; turn < 10; turn++) {
    if (jest.mocked(store.requestPurchase).mock.calls.length >= count) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error("Store purchase did not reach the native adapter.");
}

test("Play restore ignores other packages and owners, then reconciles valid receipts without finishing them locally", async () => {
  Platform.OS = "android";
  const valid: store.PurchaseAndroid = {
    id: "valid",
    productId: "credits",
    store: "google",
    platform: "android",
    purchaseState: "purchased",
    isAutoRenewing: false,
    quantity: 1,
    transactionDate: 1,
    purchaseToken: "play-token",
    packageNameAndroid: "com.foundation.reactnative.dev",
    obfuscatedAccountIdAndroid: user.id,
  };
  jest.mocked(store.getAvailablePurchases).mockResolvedValue([
    {
      ...valid,
      id: "cross-package",
      purchaseToken: "wrong-package",
      packageNameAndroid: "other.example.app",
    },
    {
      ...valid,
      id: "cross-account",
      purchaseToken: "wrong-owner",
      obfuscatedAccountIdAndroid: "other-account",
    },
    valid,
  ]);
  verification = { processed: [], google: ["play-token"], failures: [] };
  await expect(purchases.restore(true)).rejects.toMatchObject({
    code: "RECEIPT_DENIED",
    message: expect.stringContaining("Some purchases were restored."),
  });
  expect(store.restorePurchases).not.toHaveBeenCalled();
  expect(store.finishTransaction).not.toHaveBeenCalled();
  expect(JSON.parse(String(backend.mock.calls[0]?.[1]?.body))).toMatchObject({
    googleProducts: [
      {
        packageName: "com.foundation.reactnative.dev",
        productId: "credits",
        purchaseToken: "play-token",
      },
    ],
  });
});

test("store reconnection retries an unavailable store and queries only deduplicated configured SKUs", async () => {
  jest.mocked(store.initConnection).mockResolvedValueOnce(false);
  jest.mocked(store.fetchProducts).mockResolvedValueOnce([listing]);
  await expect(purchases.load([catalogProduct], false)).resolves.toEqual([]);
  await expect(
    purchases.load(
      [
        catalogProduct,
        catalogProduct,
        { ...catalogProduct, appleProductId: null },
      ],
      false,
    ),
  ).resolves.toEqual([listing]);
  expect(store.initConnection).toHaveBeenCalledTimes(2);
  expect(store.fetchProducts).toHaveBeenCalledWith({
    skus: ["credits"],
    type: "in-app",
  });
});

test("manual StoreKit restore merges unfinished receipts and surfaces unconfirmed settlement", async () => {
  jest.mocked(store.getAvailablePurchases).mockResolvedValue([receipt]);
  jest
    .mocked(store.getPendingTransactionsIOS)
    .mockResolvedValueOnce([
      receipt,
      { ...receipt, id: "1002", transactionId: "1002" },
    ]);
  verification = { processed: ["1001"], failures: [] };
  await expect(purchases.restore(true)).rejects.toMatchObject({
    code: "PENDING",
  });
  expect(store.restorePurchases).toHaveBeenCalledTimes(1);
  expect(store.finishTransaction).toHaveBeenCalledTimes(1);
  expect(
    JSON.parse(String(backend.mock.calls[0]?.[1]?.body)).appleProducts,
  ).toHaveLength(2);
});

test("Play subscription checkout selects the base offer and resolves from the native transaction event", async () => {
  Platform.OS = "android";
  const plan: Plan = {
    id: "plus",
    name: "Plus",
    currency: "USD",
    priceCents: 500,
    interval: "MONTH",
    googleProductId: "plus-sku",
    offerRevision: 2,
  };
  const details = {
    id: "plus-sku",
    platform: "android",
    type: "subs",
    currency: "USD",
    displayPrice: "$5.00",
    subscriptionOffers: [
      { id: "promo", offerTokenAndroid: "promo-token" },
      { offerTokenAndroid: "base-token" },
    ],
  } as store.ProductSubscriptionAndroid;
  const purchase: store.PurchaseAndroid = {
    id: "play",
    store: "google",
    platform: "android",
    productId: details.id,
    purchaseState: "purchased",
    isAutoRenewing: true,
    quantity: 1,
    transactionDate: 1,
    obfuscatedAccountIdAndroid: user.id,
    obfuscatedProfileIdAndroid: offer.id,
    purchaseToken: "sub-token",
  };
  verification.google = ["sub-token"];
  jest.mocked(store.requestPurchase).mockResolvedValueOnce(null);
  const completed = purchases.buy(plan, details, true);
  await waitForLaunchCount(1);
  await expect(purchases.buy(plan, details, true)).rejects.toThrow(
    "A purchase is already in progress.",
  );
  const onPurchase = jest.mocked(store.purchaseUpdatedListener).mock
    .lastCall?.[0];
  expect(onPurchase).toBeDefined();
  onPurchase?.(purchase);
  await completed;
  expect(store.requestPurchase).toHaveBeenCalledWith(
    expect.objectContaining({
      type: "subs",
      request: expect.objectContaining({
        google: {
          skus: [details.id],
          obfuscatedAccountId: user.id,
          obfuscatedProfileId: offer.id,
          subscriptionOffers: [{ sku: details.id, offerToken: "base-token" }],
        },
      }),
    }),
  );
  expect(JSON.parse(String(backend.mock.calls[0]?.[1]?.body))).toMatchObject({
    provider: "GOOGLE",
    kind: "SUBSCRIPTION",
    catalogId: plan.id,
    storeSku: details.id,
    offerRevision: 2,
    displayedPrice: { label: "$5.00", currency: "USD" },
  });
  expect(JSON.parse(String(backend.mock.calls[1]?.[1]?.body))).toMatchObject({
    googleSubscriptions: [
      { productId: details.id, purchaseToken: "sub-token" },
    ],
  });
});

test("store launch failures distinguish deferred approval from already-owned reconciliation", async () => {
  jest
    .mocked(store.requestPurchase)
    .mockRejectedValueOnce({ code: store.ErrorCode.DeferredPayment })
    .mockRejectedValueOnce({
      code: store.ErrorCode.AlreadyOwned,
      message: "already owned",
    });
  jest.mocked(store.getAvailablePurchases).mockResolvedValueOnce([receipt]);
  await expect(
    purchases.buy(catalogProduct, listing, false),
  ).rejects.toMatchObject({ code: "PENDING" });
  expect(store.finishTransaction).not.toHaveBeenCalled();
  await expect(
    purchases.buy(catalogProduct, listing, false),
  ).rejects.toMatchObject({ code: "ALREADY_OWNED" });
  expect(store.getAvailablePurchases).toHaveBeenCalledTimes(1);
  expect(store.finishTransaction).toHaveBeenCalledWith({ purchase: receipt });
});

test("unavailable connection is silent in automatic reconciliation and visible on manual restore", async () => {
  jest
    .mocked(store.initConnection)
    .mockRejectedValueOnce(new Error("Native store unavailable"))
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(false);
  await expect(purchases.restore()).resolves.toBeUndefined();
  await expect(purchases.restore(true)).rejects.toThrow(
    "The store is unavailable on this device.",
  );
  await expect(purchases.buy(catalogProduct, listing, false)).rejects.toThrow(
    "The store is unavailable on this device.",
  );
  expect(store.restorePurchases).not.toHaveBeenCalled();
  expect(store.requestPurchase).not.toHaveBeenCalled();
});

test("an unconfigured catalog skips native product lookup and a missing Play offer prevents purchase", async () => {
  Platform.OS = "android";
  await expect(
    purchases.load([{ ...catalogProduct, googleProductId: null }], false),
  ).resolves.toEqual([]);
  expect(store.fetchProducts).not.toHaveBeenCalled();
  const details = {
    id: "plan",
    platform: "android",
    type: "subs",
    subscriptionOffers: [],
  } as unknown as store.ProductSubscriptionAndroid;
  await expect(
    purchases.buy({ ...catalogProduct, offerRevision: null }, details, true),
  ).rejects.toThrow("This Play Store offer is unavailable.");
  expect(store.requestPurchase).not.toHaveBeenCalled();
});
