import { beforeEach, expect, jest, test } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { Alert, AppState, Linking, Platform } from "react-native";
import type { ReactNode } from "react";
import { api } from "../src/api/operations";
import {
  AddPaymentScreen,
  BillingProvider,
  PaymentsScreen,
  StoreScreen,
  SubscriptionsScreen,
} from "../src/features/billing";
import { SessionClient } from "../src/session/client";
import { config } from "../src/config";
import { trackCardAdded, trackStripePurchase } from "../src/native/analytics";

const mockNavigate = jest.fn();
const mockSetup = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const mockConfirmPayment = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const mockHandleNextAction =
  jest.fn<(...args: unknown[]) => Promise<unknown>>();
const mockGetPurchases = jest.fn<() => Promise<unknown[]>>(async () => []);
const mockFinish = jest.fn(async () => undefined);
const mockStoreRestore = jest.fn(async () => undefined);
const mockRemoveListener = jest.fn();
const mockLoad = jest.fn<(options: unknown) => Promise<unknown[]>>(
  async () => [],
);
const mockPurchase = jest.fn<() => Promise<unknown>>();
const mockRequest =
  jest.fn<(path: string, method?: string, body?: unknown) => Response>();
let mockClient: SessionClient;
const card = {
  id: "card",
  type: "CARD",
  last4: "4242",
  brand: "visa",
  expMonth: 3,
  expYear: 2040,
  stripePaymentMethodId: "pm_fixture",
};
const plan = {
  id: "plan",
  name: "Plus",
  interval: "MONTH",
  priceCents: 500,
  currency: "USD",
  stripePriceId: "price_fixture",
};
const product = {
  id: "premium",
  name: "Premium",
  priceCents: 1200,
  currency: "USD",
  isConsumable: false,
  value: 0,
  metadata: { type: "premium_pack" },
};

jest.mock("@react-navigation/native", () => ({
  useNavigation: () => ({ navigate: mockNavigate, canGoBack: () => false }),
}));
jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual(
    "@react-native-async-storage/async-storage/jest/async-storage-mock",
  ),
);
jest.mock("@stripe/stripe-react-native", () => ({
  CardField: (props: object) => {
    const { View } =
      jest.requireActual<typeof import("react-native")>("react-native");
    return <View testID="native-card" {...props} />;
  },
  useStripe: () => ({
    confirmSetupIntent: mockSetup,
    confirmPayment: mockConfirmPayment,
    handleNextAction: mockHandleNextAction,
  }),
}));
jest.mock("../src/config", () => ({
  config: {
    billing: true,
    stripeKey: "fixture-key",
    scheme: "foundation-test",
    androidPackage: "com.example.mobile",
  },
}));
jest.mock("../src/native/analytics", () => ({
  trackCardAdded: jest.fn(),
  trackStripePurchase: jest.fn(),
}));
jest.mock("expo-crypto", () => ({ randomUUID: () => "fixture-checkout-id" }));
jest.mock("expo-iap", () => ({
  initConnection: async () => true,
  getAvailablePurchases: () => mockGetPurchases(),
  getPendingTransactionsIOS: async () => [],
  restorePurchases: () => mockStoreRestore(),
  fetchProducts: (options: unknown) => mockLoad(options),
  requestPurchase: () => mockPurchase(),
  finishTransaction: () => mockFinish(),
  purchaseUpdatedListener: () => ({ remove: mockRemoveListener }),
  purchaseErrorListener: () => ({ remove: mockRemoveListener }),
}));
jest.mock("../src/session/provider", () => ({
  useSession: () => ({ client: mockClient, ...mockClient.snapshot() }),
}));
jest.mock("../src/features/privacy", () => ({
  usePrivacy: () => ({ billingFields: () => ({}) }),
}));

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  config.stripeKey = "fixture-key";
  config.billing = true;
  mockRequest.mockImplementation((path) => {
    if (path === api.paymentMethods.path) return Response.json([card]);
    if (path === api.plans.path) return Response.json([plan]);
    if (path.startsWith(api.subscriptions.path)) return Response.json([]);
    if (path === api.products.path) return Response.json([product]);
    if (path === api.credits.path) return Response.json({ credits: 500 });
    if (path === api.premium.path)
      return Response.json({ hasPremiumPack: true });
    if (path === api.setupIntent.path)
      return Response.json({ clientSecret: "setup-secret" });
    return new Response(null, { status: 204 });
  });
  mockClient = new SessionClient(
    "https://api.example.com",
    {
      read: async () => null,
      write: async () => undefined,
    },
    async (url, options) => {
      const location = new URL(url);
      return mockRequest(
        location.pathname + location.search,
        options?.method,
        options?.body && JSON.parse(String(options.body)),
      );
    },
  );
  await mockClient.signIn(
    {
      user: { id: "customer", name: "Customer", emailVerified: true },
      access: "access",
      refresh: "refresh",
    },
    0,
  );
});

function show(element: ReactNode, provider = false) {
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return render(
    <QueryClientProvider client={cache}>
      {provider ? <BillingProvider>{element}</BillingProvider> : element}
    </QueryClientProvider>,
  );
}

test("stored card expiry and defaults use the normalized response, and removal requires confirmation", async () => {
  let methods = [card];
  mockRequest.mockImplementation((path, method) => {
    if (path === api.paymentMethods.path) return Response.json(methods);
    if (method === "DELETE") methods = [];
    else methods = [{ ...card, isDefault: true } as typeof card];
    return new Response(null, { status: 204 });
  });
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  try {
    show(<PaymentsScreen />);
    expect(await screen.findByText(/VISA.*4242.*03\/40/)).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Set as default" }));
    expect(await screen.findByText(/Default/)).toBeTruthy();
    expect(mockRequest).toHaveBeenCalledWith(
      "/api/payments/payment-methods/card/set-default",
      "POST",
      undefined,
    );
    fireEvent.press(screen.getByRole("button", { name: "Remove" }));
    expect(
      mockRequest.mock.calls.some(([, method]) => method === "DELETE"),
    ).toBe(false);
    await act(async () =>
      alert.mock.calls
        .at(-1)?.[2]
        ?.find((button) => button.style === "destructive")
        ?.onPress?.(),
    );
    expect(await screen.findByText("No payment methods saved.")).toBeTruthy();
  } finally {
    alert.mockRestore();
  }
});

test("a keyless client can manage saved cards with the API", async () => {
  config.stripeKey = "";
  const fallback = mockRequest.getMockImplementation()!;
  let isDefault = false;
  mockRequest.mockImplementation((path, method, body) => {
    if (path === api.paymentMethods.path)
      return Response.json([{ ...card, isDefault }]);
    if (path === api.defaultPayment.path.replace(":id", card.id)) {
      isDefault = true;
      return new Response(null, { status: 204 });
    }
    return fallback(path, method, body);
  });
  show(<PaymentsScreen />);
  expect(
    await screen.findByText("Adding cards is unavailable for this deployment."),
  ).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Add payment method" }),
  ).toBeNull();
  fireEvent.press(
    await screen.findByRole("button", { name: "Set as default" }),
  );
  expect(await screen.findByText(/VISA.*Default/)).toBeTruthy();
});

test("adding a card with no Stripe key shows a clear unavailable state", () => {
  config.stripeKey = undefined;
  show(<AddPaymentScreen />);
  expect(
    screen.getByText("Adding cards is unavailable for this deployment."),
  ).toBeTruthy();
  expect(screen.queryByTestId("native-card")).toBeNull();
});

test("a successful card setup is reused when the backend attach request needs retry", async () => {
  mockSetup.mockResolvedValueOnce({
    setupIntent: { status: "Succeeded", paymentMethodId: "pm_confirmed" },
  });
  let attaches = 0;
  mockRequest.mockImplementation((path) => {
    if (path === api.setupIntent.path)
      return Response.json({ clientSecret: "setup-secret" });
    if (path === api.addPayment.path && ++attaches === 1)
      return Response.json(
        { error: "Card could not be attached" },
        { status: 503 },
      );
    return Response.json({ ...card, stripePaymentMethodId: "pm_confirmed" });
  });
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  try {
    show(<AddPaymentScreen />);
    expect(screen.getByRole("button", { name: "Save card" })).toBeDisabled();
    fireEvent(screen.getByTestId("native-card"), "cardChange", {
      complete: true,
    });
    fireEvent.press(
      screen.getByRole("checkbox", { name: "Set as default payment method" }),
    );
    fireEvent.press(screen.getByRole("button", { name: "Save card" }));
    expect(await screen.findByText("Card could not be attached")).toBeTruthy();
    expect(screen.queryByTestId("native-card")).toBeNull();
    fireEvent.press(screen.getByRole("button", { name: "Retry saving card" }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("Payments"));
    expect(mockSetup).toHaveBeenCalledTimes(1);
    expect(mockRequest).toHaveBeenLastCalledWith(api.addPayment.path, "POST", {
      paymentMethodId: "pm_confirmed",
      makeDefault: false,
    });
    expect(trackCardAdded).toHaveBeenCalledWith("customer");
  } finally {
    alert.mockRestore();
  }
});

test("a definitive rejection after an interrupted attach allows a new card", async () => {
  mockSetup
    .mockResolvedValueOnce({
      setupIntent: { status: "Succeeded", paymentMethodId: "pm_rejected" },
    })
    .mockResolvedValueOnce({
      setupIntent: { status: "Succeeded", paymentMethodId: "pm_replacement" },
    });
  let attaches = 0;
  mockRequest.mockImplementation((path) => {
    if (path === api.setupIntent.path)
      return Response.json({ clientSecret: "setup-secret" });
    if (++attaches === 1)
      return Response.json({ error: "Interrupted" }, { status: 503 });
    if (attaches === 2)
      return Response.json({ error: "Card rejected" }, { status: 400 });
    return Response.json({ ...card, stripePaymentMethodId: "pm_replacement" });
  });
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  try {
    show(<AddPaymentScreen />);
    fireEvent(screen.getByTestId("native-card"), "cardChange", {
      complete: true,
    });
    fireEvent.press(screen.getByRole("button", { name: "Save card" }));
    expect(await screen.findByText("Interrupted")).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "Retry saving card" }));
    expect(await screen.findByText("Card rejected")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save card" })).toBeDisabled();
    fireEvent(screen.getByTestId("native-card"), "cardChange", {
      complete: true,
    });
    fireEvent.press(screen.getByRole("button", { name: "Save card" }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("Payments"));
    expect(mockSetup).toHaveBeenCalledTimes(2);
    expect(mockRequest).toHaveBeenLastCalledWith(api.addPayment.path, "POST", {
      paymentMethodId: "pm_replacement",
      makeDefault: true,
    });
  } finally {
    alert.mockRestore();
  }
});

test("an owned premium pack cannot be repurchased and the balance comes from the API", async () => {
  show(<StoreScreen />);
  expect(await screen.findByText("500 credits")).toBeTruthy();
  expect(await screen.findByText("Premium pack unlocked")).toBeTruthy();
  expect(await screen.findByRole("button", { name: "Owned" })).toBeDisabled();
});

test("subscriptions load independently and manual restore reconciles through the store adapter", async () => {
  const view = show(<SubscriptionsScreen />, true);
  expect(await screen.findByText("Plus")).toBeTruthy();
  expect(
    await screen.findByText("You don’t have an active subscription."),
  ).toBeTruthy();
  expect(
    await screen.findByRole("button", { name: "Subscribe" }),
  ).toBeEnabled();
  await waitFor(() => expect(mockGetPurchases).toHaveBeenCalled());
  fireEvent.press(screen.getByRole("button", { name: "Restore purchases" }));
  expect(await screen.findByText("No purchases to restore.")).toBeTruthy();
  expect(mockStoreRestore).toHaveBeenCalledTimes(1);
  await act(async () => view.unmount());
  expect(mockRemoveListener).toHaveBeenCalledTimes(2);
});

test("Stripe cancellation is confirmed and the paid period stays active until its end", async () => {
  const renewal = {
    id: "sub",
    planId: plan.id,
    provider: "STRIPE",
    status: "ACTIVE",
    isEntitled: true,
    planName: "Plus membership",
    currentPeriodEnd: "2040-04-04",
  };
  let subscription = renewal;
  const fallback = mockRequest.getMockImplementation()!;
  mockRequest.mockImplementation((path, method, body) => {
    if (path === api.cancelSubscription.path && method === "POST") {
      subscription = { ...renewal, status: "CANCELED" };
      return Response.json(subscription);
    }
    if (path.startsWith(api.subscriptions.path))
      return Response.json([subscription]);
    return fallback(path, method, body);
  });
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
  try {
    show(<SubscriptionsScreen />);
    expect(
      await screen.findByText("You have an active subscription."),
    ).toBeTruthy();
    expect(screen.getByText("Plus membership")).toBeTruthy();
    expect(screen.getByText(/Renews on/)).toBeTruthy();
    expect(
      await screen.findByRole("button", { name: "Current plan" }),
    ).toBeDisabled();
    fireEvent.press(
      screen.getByRole("button", { name: "Cancel subscription" }),
    );
    expect(mockRequest.mock.calls.some(([, method]) => method === "POST")).toBe(
      false,
    );
    await act(async () =>
      alert.mock.lastCall?.[2]
        ?.find((button) => button.style === "destructive")
        ?.onPress?.(),
    );
    expect(await screen.findByText(/Scheduled to cancel/)).toBeTruthy();
    expect(screen.getByText("You have an active subscription.")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Resume subscription" }),
    ).toBeEnabled();
    expect(mockRequest).toHaveBeenCalledWith(
      api.cancelSubscription.path,
      "POST",
      { subscriptionId: "sub" },
    );
  } finally {
    alert.mockRestore();
  }
});

test.each([
  ["APPLE", "https://apps.apple.com/account/subscriptions"],
  [
    "GOOGLE",
    "https://play.google.com/store/account/subscriptions?package=com.example.mobile",
  ],
])(
  "manageable %s subscriptions open their store and block a second Stripe subscription",
  async (provider, storeUrl) => {
    const fallback = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, method, body) =>
      path.startsWith(api.subscriptions.path)
        ? Response.json([
            {
              id: "sub",
              planId: plan.id,
              provider,
              status: "PAST_DUE",
              isEntitled: false,
              isManageable: true,
            },
          ])
        : fallback(path, method, body),
    );
    const open = jest
      .spyOn(Linking, "openURL")
      .mockRejectedValueOnce(new Error("not available"));
    const alert = jest
      .spyOn(Alert, "alert")
      .mockImplementation(() => undefined);
    try {
      show(<SubscriptionsScreen />);
      const manage = await screen.findByRole("button", {
        name: "Manage in store",
      });
      expect(
        screen.getByRole("button", { name: "Current plan" }),
      ).toBeDisabled();
      expect(
        screen.queryByRole("button", { name: "Cancel subscription" }),
      ).toBeNull();
      fireEvent.press(manage);
      expect(open).toHaveBeenCalledWith(storeUrl);
      await waitFor(() =>
        expect(alert).toHaveBeenCalledWith("Unable to open the store"),
      );
    } finally {
      open.mockRestore();
      alert.mockRestore();
    }
  },
);

test("store query errors are retryable and an empty catalog does not offer a purchase", async () => {
  const fallback = mockRequest.getMockImplementation()!;
  let failures = 1;
  mockRequest.mockImplementation((path, method, body) => {
    if (path === api.products.path)
      return failures-- > 0
        ? Response.json({ error: "Catalog unavailable" }, { status: 503 })
        : Response.json([]);
    return fallback(path, method, body);
  });
  show(<StoreScreen />);
  expect(screen.getAllByText("Loading…").length).toBeGreaterThan(0);
  expect(await screen.findByText("Catalog unavailable")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("No products are available.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Buy" })).toBeNull();
});

test.each([
  [
    {
      error: {
        message: "Other error",
        localizedMessage: "Card authorization failed",
      },
    },
    "Card authorization failed",
  ],
  [
    { setupIntent: { status: "Processing", paymentMethodId: "pm_processing" } },
    "Card setup is awaiting confirmation.",
  ],
])(
  "a card setup without confirmation cannot attach a card (%s)",
  async (result, message) => {
    mockSetup.mockResolvedValueOnce(result);
    show(<AddPaymentScreen />);
    fireEvent(screen.getByTestId("native-card"), "cardChange", {
      complete: true,
    });
    fireEvent.press(screen.getByRole("button", { name: "Save card" }));
    expect(await screen.findByText(message)).toBeTruthy();
    expect(mockRequest.mock.calls.map(([path]) => path)).toEqual([
      api.setupIntent.path,
    ]);
    expect(mockNavigate).not.toHaveBeenCalled();
  },
);

test("native Store prices win over Stripe and a verified transaction refreshes the credits balance", async () => {
  const appleProduct = {
    ...product,
    name: "Credits",
    appleProductId: "credits",
    isConsumable: true,
    description: "Ten credits",
  };
  const transaction = {
    id: "1001",
    transactionId: "1001",
    appAccountToken: "customer",
    productId: "credits",
    store: "apple",
    platform: "ios",
    purchaseState: "purchased",
  };
  let balance = 500;
  mockLoad.mockResolvedValueOnce([
    {
      id: "credits",
      platform: "ios",
      type: "in-app",
      displayPrice: "€1.50",
      currency: "EUR",
    },
  ]);
  mockPurchase.mockResolvedValueOnce(transaction);
  const fallback = mockRequest.getMockImplementation()!;
  mockRequest.mockImplementation((path, method, body) => {
    if (path === api.products.path) return Response.json([appleProduct]);
    if (path === api.credits.path) return Response.json({ credits: balance });
    if (path === api.syncPurchases.path) {
      balance += 10;
      return Response.json({
        subscriptions: [],
        iapSync: { appleTransactionIds: ["1001"], failures: [] },
      });
    }
    return fallback(path, method, body);
  });
  const view = show(<StoreScreen />, true);
  expect(await screen.findByText("€1.50")).toBeTruthy();
  expect(screen.getByText("Ten credits")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Buy" }));
  expect(await screen.findByText("Purchase confirmed.")).toBeTruthy();
  expect(await screen.findByText("510 credits")).toBeTruthy();
  expect(mockRequest).toHaveBeenCalledWith(
    api.syncPurchases.path,
    "POST",
    expect.objectContaining({
      appleProducts: [
        expect.objectContaining({
          transactionId: "1001",
          productId: "credits",
        }),
      ],
    }),
  );
  view.unmount();
});

test("Play subscription requires an offered base plan and uses the store presentation price", async () => {
  const previous = Platform.OS;
  Platform.OS = "android";
  try {
    config.stripeKey = undefined;
    const fallback = mockRequest.getMockImplementation()!;
    const extra = {
      ...plan,
      id: "other",
      name: "Other plan",
      googleProductId: "no-offer",
    };
    mockRequest.mockImplementation((path, method, body) => {
      if (path === api.plans.path)
        return Response.json([
          {
            ...plan,
            googleProductId: "plus",
            description: "Plus access",
            intervalCount: 3,
          },
          extra,
        ]);
      if (path === api.syncPurchases.path)
        return Response.json({
          subscriptions: [],
          iapSync: { googlePurchaseTokens: ["sub-token"], failures: [] },
        });
      return fallback(path, method, body);
    });
    mockLoad.mockResolvedValueOnce([
      {
        id: "plus",
        type: "subs",
        platform: "android",
        displayPrice: "$10.00",
        subscriptionOffers: [{ offerTokenAndroid: "base-token" }],
      },
      {
        id: "no-offer",
        type: "subs",
        platform: "android",
        displayPrice: "$1.00",
        subscriptionOffers: [],
      },
    ]);
    mockPurchase.mockResolvedValueOnce({
      id: "play",
      store: "google",
      platform: "android",
      productId: "plus",
      purchaseState: "purchased",
      purchaseToken: "sub-token",
    });
    const view = show(<SubscriptionsScreen />, true);
    expect(await screen.findByText("$10.00 / 3 months")).toBeTruthy();
    expect(screen.queryByText(/\$1\.00/)).toBeNull();
    const [available, unavailable] = screen.getAllByRole("button", {
      name: "Subscribe",
    });
    expect(available).toBeEnabled();
    expect(unavailable).toBeDisabled();
    fireEvent.press(available!);
    expect(await screen.findByText("Subscription confirmed.")).toBeTruthy();
    expect(mockPurchase).toHaveBeenCalledTimes(1);
    view.unmount();
  } finally {
    Platform.OS = previous;
  }
});

test("the first Stripe invoice with a client secret and null status is paid by mounted checkout", async () => {
  const firstInvoice = {
    id: "first-subscription",
    planId: plan.id,
    provider: "STRIPE",
    status: "INCOMPLETE",
    isEntitled: false,
    isManageable: false,
  };
  const secret = "pi_first_invoice_secret";
  const active = { ...firstInvoice, status: "ACTIVE", isEntitled: true };
  let invoicePaid = false;
  let entitled = false;
  mockConfirmPayment.mockImplementation(async () => {
    invoicePaid = true;
    return { paymentIntent: { status: "Succeeded" } };
  });
  const fallback = mockRequest.getMockImplementation()!;
  mockRequest.mockImplementation((path, method, body) => {
    if (path === api.subscribeStripe.path)
      return Response.json({
        subscription: entitled ? active : firstInvoice,
        subscriptionAction: "created",
        paymentIntentClientSecret: entitled ? null : secret,
        paymentIntentStatus: entitled ? "succeeded" : null,
      });
    if (path === api.subscription.path.replace(":id", firstInvoice.id))
      return Response.json(entitled && invoicePaid ? active : firstInvoice);
    if (path.startsWith(api.subscriptions.path))
      return Response.json(entitled ? [active] : []);
    return fallback(path, method, body);
  });
  show(<SubscriptionsScreen />);
  fireEvent.press(await screen.findByRole("button", { name: "Subscribe" }));
  expect(
    await screen.findByText(
      "The subscription is awaiting payment confirmation.",
    ),
  ).toBeTruthy();
  expect(mockConfirmPayment).toHaveBeenCalledWith(secret, {
    paymentMethodType: "Card",
    paymentMethodData: { paymentMethodId: card.stripePaymentMethodId },
  });
  expect(mockHandleNextAction).not.toHaveBeenCalled();

  // The backend can lag behind Stripe. Retry the original request once it catches up.
  entitled = true;
  fireEvent.press(await screen.findByRole("button", { name: "Subscribe" }));
  expect(await screen.findByText("Subscription confirmed.")).toBeTruthy();
  expect(
    await screen.findByText("You have an active subscription."),
  ).toBeTruthy();
  expect(mockConfirmPayment).toHaveBeenCalledTimes(1);
  const attempts = mockRequest.mock.calls.filter(
    ([path]) => path === api.subscribeStripe.path,
  );
  expect(attempts).toEqual(
    Array.from({ length: 2 }, () => [
      api.subscribeStripe.path,
      "POST",
      expect.objectContaining({
        planId: plan.id,
        paymentMethodId: card.stripePaymentMethodId,
        requestId: "fixture-checkout-id",
      }),
    ]),
  );
  expect(
    await AsyncStorage.getItem(
      "foundation.checkout:customer:subscription:plan:pm_fixture",
    ),
  ).toBeNull();
});

const fixtureApi = process.env.FOUNDATION_PARITY_API_URL;
const fixtureControl = process.env.FOUNDATION_PARITY_CONTROL_URL;
const ecosystemTest = fixtureApi && fixtureControl ? test : test.skip;

async function control(path: string, body: object) {
  for (const address of [fixtureApi!, fixtureControl!]) {
    expect(new URL(address).hostname).toBe("127.0.0.1");
  }
  const response = await fetch(fixtureControl + "/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  expect(response.status).toBe(200);
  return response.json();
}

ecosystemTest(
  "the mounted Stripe checkout confirms and reads entitlement from Express",
  async () => {
    const account = await control("customer", { name: "Mounted checkout" });
    const paymentSteps: unknown[] = [];
    mockClient = new SessionClient(
      fixtureApi!,
      { read: async () => null, write: async () => undefined },
      async (url, init) => {
        const response = await fetch(url, init);
        if (new URL(url).pathname.endsWith(api.subscribeStripe.path)) {
          paymentSteps.push(await response.clone().json());
        }
        return response;
      },
    );
    const identity = await mockClient.request(api.login, {
      body: { email: account.email, password: account.password },
    });
    await mockClient.signIn(identity, 0);
    mockConfirmPayment.mockImplementation(async (clientSecret) => {
      await control("stripe/confirm", { clientSecret });
      return {
        paymentIntent: { status: "Succeeded", amount: 500, currency: "usd" },
      };
    });
    show(<SubscriptionsScreen />);
    const subscribe = await screen.findAllByRole(
      "button",
      { name: "Subscribe", disabled: false },
      { timeout: 5000 },
    );
    fireEvent.press(subscribe[0]!);
    expect(
      await screen.findByText("Subscription confirmed.", {}, { timeout: 5000 }),
    ).toBeTruthy();
    expect(paymentSteps).toEqual([
      expect.objectContaining({
        paymentIntentStatus: null,
        paymentIntentClientSecret: expect.any(String),
      }),
    ]);
    expect(mockConfirmPayment).toHaveBeenCalledWith(expect.any(String), {
      paymentMethodType: "Card",
      paymentMethodData: { paymentMethodId: account.card },
    });
    const subscriptions = await mockClient.request(api.subscriptions);
    expect(subscriptions).toEqual([
      expect.objectContaining({ isEntitled: true }),
    ]);
    expect(
      (await control("stripe/state", { userId: account.id })).subscriptions,
    ).toEqual([expect.objectContaining({ status: "active" })]);
    expect(trackStripePurchase).toHaveBeenCalledWith(
      account.id,
      expect.objectContaining({ price_cents: 500, currency: "USD" }),
    );
  },
  30_000,
);

ecosystemTest(
  "mounted card setup retries an interrupted attachment against Express",
  async () => {
    const account = await control("customer", { name: "Card setup fixture" });
    const paymentMethodId = "pm_" + account.id.replaceAll("-", "");
    const attempts: string[] = [];
    mockClient = new SessionClient(
      fixtureApi!,
      { read: async () => null, write: async () => undefined },
      async (url, init) => {
        const response = await fetch(url, init);
        if (new URL(url).pathname.endsWith(api.addPayment.path)) {
          expect(response.status).toBe(201);
          attempts.push(JSON.parse(String(init?.body)).paymentMethodId);
          if (attempts.length === 1)
            return Response.json(
              { error: "Attachment response interrupted" },
              { status: 503 },
            );
        }
        return response;
      },
    );
    const identity = await mockClient.request(api.login, {
      body: { email: account.email, password: account.password },
    });
    await mockClient.signIn(identity, 0);
    mockSetup.mockResolvedValueOnce({
      setupIntent: { status: "Succeeded", paymentMethodId },
    });
    const alert = jest
      .spyOn(Alert, "alert")
      .mockImplementation(() => undefined);
    try {
      show(<AddPaymentScreen />);
      fireEvent(screen.getByTestId("native-card"), "cardChange", {
        complete: true,
      });
      fireEvent.press(screen.getByRole("button", { name: "Save card" }));
      expect(
        await screen.findByText("Attachment response interrupted"),
      ).toBeTruthy();
      fireEvent.press(
        screen.getByRole("button", { name: "Retry saving card" }),
      );
      await waitFor(() =>
        expect(mockNavigate).toHaveBeenCalledWith("Payments"),
      );
      expect(mockSetup).toHaveBeenCalledTimes(1);
      expect(attempts).toEqual([paymentMethodId, paymentMethodId]);
      const cards = await mockClient.request(api.paymentMethods);
      expect(
        cards.filter((card) => card.stripePaymentMethodId === paymentMethodId),
      ).toHaveLength(1);
    } finally {
      alert.mockRestore();
    }
  },
  30_000,
);

ecosystemTest(
  "mounted restoration checks Apple receipt ownership through Express",
  async () => {
    const owner = await control("customer", { name: "Receipt owner" });
    const recipient = await control("customer", { name: "Restore requester" });
    const transactionId = String(Date.now());
    await control("store/apple", {
      transactionId,
      productId: "sub.monthly",
      appAccountToken: owner.id,
      startDate: Date.now() - 1_000,
      expiresDate: Date.now() + 30 * 86_400_000,
    });
    mockGetPurchases.mockResolvedValue([
      {
        id: transactionId,
        transactionId,
        store: "apple",
        productId: "sub.monthly",
        purchaseState: "purchased",
        appAccountToken: owner.id,
      },
    ]);
    const result = jest.replaceProperty(Platform, "OS", "ios");
    try {
      mockClient = new SessionClient(fixtureApi!, {
        read: async () => null,
        write: async () => undefined,
      });
      const identity = await mockClient.request(api.login, {
        body: { email: recipient.email, password: recipient.password },
      });
      await mockClient.signIn(identity, 0);
      const view = show(<SubscriptionsScreen />, true);
      const restore = await screen.findByRole("button", {
        name: "Restore purchases",
      });
      await screen.findAllByRole("button", { name: "Subscribe" });
      fireEvent.press(restore);
      expect(
        await screen.findByText(
          /belong to another account or could not be verified/,
        ),
      ).toBeTruthy();
      expect(screen.queryByText("Purchases restored.")).toBeNull();
      expect(await mockClient.request(api.subscriptions)).toEqual([]);
      expect(mockFinish).not.toHaveBeenCalled();
      view.unmount();

      mockStoreRestore.mockClear();
      mockGetPurchases.mockImplementation(async () =>
        mockStoreRestore.mock.calls.length
          ? [
              {
                id: transactionId,
                transactionId,
                store: "apple",
                productId: "sub.monthly",
                purchaseState: "purchased",
                appAccountToken: owner.id,
              },
            ]
          : [],
      );
      mockClient = new SessionClient(fixtureApi!, {
        read: async () => null,
        write: async () => undefined,
      });
      const rightfulOwner = await mockClient.request(api.login, {
        body: { email: owner.email, password: owner.password },
      });
      await mockClient.signIn(rightfulOwner, 0);
      show(<SubscriptionsScreen />, true);
      const ownerRestore = await screen.findByRole("button", {
        name: "Restore purchases",
      });
      await screen.findAllByRole("button", { name: "Subscribe" });
      fireEvent.press(ownerRestore);
      expect(await screen.findByText("Purchases restored.")).toBeTruthy();
      expect(await mockClient.request(api.subscriptions)).toEqual([
        expect.objectContaining({ provider: "APPLE", isEntitled: true }),
      ]);
      expect(mockFinish).toHaveBeenCalledTimes(1);
    } finally {
      result.restore();
      mockGetPurchases.mockResolvedValue([]);
    }
  },
  30_000,
);

ecosystemTest(
  "mounted Play Store restoration grants the receipt to the matching account",
  async () => {
    const account = await control("customer", { name: "Play receipt owner" });
    const purchaseToken = "play_" + account.id;
    await control("store/google", { token: purchaseToken, userId: account.id });
    const platform = jest.replaceProperty(Platform, "OS", "android");
    const androidPackage = jest.replaceProperty(
      config,
      "androidPackage",
      "com.audit.app",
    );
    try {
      mockClient = new SessionClient(fixtureApi!, {
        read: async () => null,
        write: async () => undefined,
      });
      const identity = await mockClient.request(api.login, {
        body: { email: account.email, password: account.password },
      });
      await mockClient.signIn(identity, 0);
      show(<SubscriptionsScreen />, true);
      const restore = await screen.findByRole("button", {
        name: "Restore purchases",
      });
      await screen.findAllByRole("button", { name: "Subscribe" });
      await waitFor(() => expect(mockGetPurchases).toHaveBeenCalled());
      mockGetPurchases.mockResolvedValue([
        {
          id: "GPA.fixtures",
          purchaseToken,
          store: "google",
          productId: "sub.monthly",
          purchaseState: "purchased",
          packageNameAndroid: "com.audit.app",
          obfuscatedAccountIdAndroid: account.id,
        },
      ]);
      fireEvent.press(restore);
      expect(await screen.findByText("Purchases restored.")).toBeTruthy();
      expect(await mockClient.request(api.subscriptions)).toEqual([
        expect.objectContaining({ provider: "GOOGLE", isEntitled: true }),
      ]);
    } finally {
      platform.restore();
      androidPackage.restore();
      mockGetPurchases.mockResolvedValue([]);
    }
  },
  30_000,
);

test("a Stripe past-due subscription retries payment with the default usable card and confirms entitlement", async () => {
  const pastDue = {
    id: "sub",
    planId: plan.id,
    provider: "STRIPE",
    status: "PAST_DUE",
    isEntitled: false,
    isManageable: true,
  };
  let active = false;
  const fallback = mockRequest.getMockImplementation()!;
  mockRequest.mockImplementation((path, method, body) => {
    if (path === api.paymentMethods.path)
      return Response.json([
        { ...card, isDefault: false },
        { ...card, id: "unusable", type: "BANK", isDefault: true },
        {
          ...card,
          id: "chosen",
          stripePaymentMethodId: "pm_default",
          isDefault: true,
        },
      ]);
    if (path === api.subscribeStripe.path)
      return Response.json({
        subscription: pastDue,
        subscriptionAction: "created",
        paidInvoiceAmount: { amountCents: 500, currency: "USD" },
      });
    if (path === api.subscription.path.replace(":id", "sub")) {
      active = true;
      return Response.json({ ...pastDue, isEntitled: true, status: "ACTIVE" });
    }
    if (path.startsWith(api.subscriptions.path))
      return Response.json([
        active ? { ...pastDue, isEntitled: true, status: "ACTIVE" } : pastDue,
      ]);
    return fallback(path, method, body);
  });
  show(<SubscriptionsScreen />);
  fireEvent.press(await screen.findByRole("button", { name: "Retry payment" }));
  expect(await screen.findByText("Subscription confirmed.")).toBeTruthy();
  expect(
    await screen.findByText("You have an active subscription."),
  ).toBeTruthy();
  expect(mockRequest).toHaveBeenCalledWith(
    api.subscribeStripe.path,
    "POST",
    expect.objectContaining({
      planId: plan.id,
      paymentMethodId: "pm_default",
      requestId: expect.any(String),
    }),
  );
});

test("billing resumes reconciliation at most once per minute and cleans up its lifecycle listener", async () => {
  const time = jest.spyOn(Date, "now").mockReturnValue(120_000);
  let onState: (state: "active" | "background") => void = () => undefined;
  const remove = jest.fn();
  const appState = jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((_event, callback) => {
      onState = callback;
      return { remove };
    });
  try {
    const view = show(<PaymentsScreen />, true);
    expect(await screen.findByText(/VISA/)).toBeTruthy();
    await waitFor(() => expect(mockGetPurchases).toHaveBeenCalledTimes(1));
    act(() => onState("background"));
    act(() => onState("active"));
    expect(mockGetPurchases).toHaveBeenCalledTimes(1);
    time.mockReturnValue(180_000);
    await act(async () => onState("active"));
    expect(mockGetPurchases).toHaveBeenCalledTimes(2);
    fireEvent.press(screen.getByRole("button", { name: "Add payment method" }));
    expect(mockNavigate).toHaveBeenCalledWith("AddPayment");
    view.unmount();
    expect(remove).toHaveBeenCalled();
  } finally {
    time.mockRestore();
    appState.mockRestore();
  }
});

test("independent subscription failures each retry their own endpoint and reveal empty data", async () => {
  const state = new Map([
    [api.plans.path, "Plans offline"],
    [api.paymentMethods.path, "Cards offline"],
    [
      api.subscriptions.path + "?includeManageable=true",
      "Subscriptions offline",
    ],
  ]);
  mockRequest.mockImplementation((path) => {
    const message = state.get(path);
    if (message) {
      state.delete(path);
      return Response.json({ error: message }, { status: 503 });
    }
    return Response.json([]);
  });
  show(<SubscriptionsScreen />);
  for (const message of [
    "Plans offline",
    "Cards offline",
    "Subscriptions offline",
  ]) {
    expect(await screen.findByText(message)).toBeTruthy();
  }
  for (const retry of screen.getAllByRole("button", { name: "Try again" }))
    fireEvent.press(retry);
  expect(await screen.findByText("No plans are available.")).toBeTruthy();
  expect(screen.getByText("No saved payment method.")).toBeTruthy();
  expect(
    screen.getByText("You don’t have an active subscription."),
  ).toBeTruthy();
  mockRequest.mockClear();
  fireEvent.press(
    screen.getByRole("button", { name: "Refresh subscriptions" }),
  );
  await waitFor(() =>
    expect(mockRequest.mock.calls.map(([path]) => path).sort()).toEqual(
      [
        api.plans.path,
        api.paymentMethods.path,
        api.subscriptions.path + "?includeManageable=true",
      ].sort(),
    ),
  );
});

test("Store retries balance and entitlement independently and prevents access after a failed Stripe settlement", async () => {
  const available = {
    ...product,
    isConsumable: true,
    currency: "JPY",
    priceCents: 1200,
    stripeProductId: "prod",
    description: "Credits for the store",
  };
  const failed = new Set([api.credits.path, api.premium.path]);
  const fallback = mockRequest.getMockImplementation()!;
  mockRequest.mockImplementation((path, method, body) => {
    if (failed.delete(path))
      return Response.json(
        {
          error:
            path === api.credits.path
              ? "Balance unavailable"
              : "Premium unavailable",
        },
        { status: 503 },
      );
    if (path === api.products.path) return Response.json([available]);
    if (path === api.premium.path)
      return Response.json({ hasPremiumPack: false });
    if (path === api.purchaseStripe.path)
      return Response.json({ purchase: { id: "purchase", status: "PENDING" } });
    if (path === api.finalizeStripe.path)
      return Response.json({
        purchase: { id: "purchase", status: "REFUNDED" },
      });
    return fallback(path, method, body);
  });
  show(<StoreScreen />);
  expect(await screen.findByText("Balance unavailable")).toBeTruthy();
  expect(await screen.findByText("Premium unavailable")).toBeTruthy();
  for (const retry of screen.getAllByRole("button", { name: "Try again" }))
    fireEvent.press(retry);
  expect(await screen.findByText("500 credits")).toBeTruthy();
  expect(screen.getByText("Premium pack available")).toBeTruthy();
  expect(screen.getByText(/1,200/)).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Buy" }));
  expect(
    await screen.findByText("The payment did not provide access to this item."),
  ).toBeTruthy();
  expect(screen.queryByText("Purchase confirmed.")).toBeNull();
  expect(screen.getByRole("button", { name: "Buy" })).toBeEnabled();
});

test("payment methods retry a failed list and preserve a saved card after a failed default update", async () => {
  let listFailed = false;
  mockRequest.mockImplementation((path) => {
    if (path === api.paymentMethods.path) {
      if (!listFailed) {
        listFailed = true;
        return Response.json({ error: "Cards unavailable" }, { status: 503 });
      }
      return Response.json([{ id: "card" }]);
    }
    return Response.json(
      { error: "Could not change default" },
      { status: 503 },
    );
  });
  show(<PaymentsScreen />);
  expect(await screen.findByText("Cards unavailable")).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText(/CARD.*—/)).toBeTruthy();
  fireEvent.press(screen.getByRole("button", { name: "Set as default" }));
  expect(await screen.findByText("Could not change default")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Remove" })).toBeEnabled();
});
