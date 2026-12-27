import { beforeEach, expect, jest, test } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { api } from "../src/api/operations";
import type { Payment, Product } from "../src/api/models";
import { stripeReturnUrl, useCheckout } from "../src/features/checkout";
import { SessionClient } from "../src/session/client";
import { Button, Copy, Failure } from "../src/ui/components";

let mockClient: SessionClient;
const mockHandleNextAction = jest.fn<() => Promise<object>>();
const mockTrackPurchase = jest.fn();
const customer = { id: "customer", name: "Customer", emailVerified: true };
const offer: Product = {
  id: "credits",
  currency: "USD",
  priceCents: 500,
  name: "Credits",
  stripeProductId: "prod_credits",
  isConsumable: true,
  isOwned: false,
  value: 100,
};
const payment: Payment = {
  id: "card",
  stripePaymentMethodId: "pm_saved",
  type: "CARD",
  isDefault: true,
  expiryMonth: null,
  expiryYear: null,
};
const attempts: string[] = [];
let settled: { status: string; awaitingFulfillment?: boolean };

jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual(
    "@react-native-async-storage/async-storage/jest/async-storage-mock",
  ),
);
jest.mock("@stripe/stripe-react-native", () => ({
  useStripe: () => ({ handleNextAction: mockHandleNextAction }),
}));
jest.mock("../src/config", () => ({
  config: { stripeKey: "sandbox-public-key", scheme: "foundation-rn" },
}));
jest.mock("expo-crypto", () => ({
  randomUUID: () => mockRandomUuid(),
}));
jest.mock("../src/features/privacy", () => ({
  usePrivacy: () => ({ billingFields: () => ({}) }),
}));
jest.mock("../src/native/analytics", () => ({
  trackStripePurchase: (...args: unknown[]) => mockTrackPurchase(...args),
}));
jest.mock("../src/session/provider", () => ({
  useSession: () => ({ client: mockClient, ...mockClient.snapshot() }),
}));
const mockRandomUuid = jest.fn<() => string>();

beforeEach(async () => {
  await AsyncStorage.clear();
  attempts.length = 0;
  settled = { status: "SUCCEEDED" };
  mockHandleNextAction.mockReset();
  mockHandleNextAction.mockResolvedValue({});
  mockTrackPurchase.mockClear();
  mockRandomUuid.mockReset();
  mockRandomUuid
    .mockReturnValueOnce("checkout-request")
    .mockReturnValue("unexpected-new-request");
  mockClient = new SessionClient(
    "https://foundation.example",
    {
      read: async () => null,
      write: async () => undefined,
    },
    async (url, init) => {
      const body = JSON.parse(String(init?.body));
      if (url.endsWith(api.purchaseStripe.path)) {
        attempts.push(body.requestId);
        expect(body).toMatchObject({
          paymentMethodId: "pm_saved",
          productId: "credits",
        });
        return Response.json({
          purchase: { id: "purchase", status: "PENDING" },
          paymentIntentClientSecret: "pi_sandbox_secret",
          paymentIntentStatus: "requires_action",
        });
      }
      expect(new URL(url).pathname).toBe(api.finalizeStripe.path);
      expect(body).toEqual({ purchaseId: "purchase" });
      return Response.json({ purchase: { id: "purchase", ...settled } });
    },
  );
  await mockClient.signIn(
    { user: customer, access: "access", refresh: "refresh" },
    0,
  );
});

function CheckoutProbe() {
  const checkout = useCheckout();
  return (
    <>
      <Button
        label="Buy"
        busy={checkout.busy}
        onPress={() =>
          checkout.run(() => checkout.purchase(offer, payment), "Confirmed")
        }
      />
      <Copy>{checkout.notice}</Copy>
      {checkout.error !== undefined && <Failure error={checkout.error} />}
    </>
  );
}

function show() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })
      }
    >
      <CheckoutProbe />
    </QueryClientProvider>,
  );
}

test("Stripe challenge cancellation keeps the checkout retryable without claiming success", async () => {
  mockHandleNextAction.mockResolvedValueOnce({
    error: { code: "Canceled", message: "Canceled" },
  });
  show();
  fireEvent.press(screen.getByRole("button", { name: "Buy" }));
  expect(
    await screen.findByText("Payment authentication canceled."),
  ).toBeTruthy();
  expect(mockTrackPurchase).not.toHaveBeenCalled();
  expect(mockHandleNextAction).toHaveBeenCalledWith(
    "pi_sandbox_secret",
    stripeReturnUrl,
  );
  expect(stripeReturnUrl).toBe("foundation-rn://safepay");

  fireEvent.press(await screen.findByRole("button", { name: "Buy" }));
  expect(await screen.findByText("Confirmed")).toBeTruthy();
  expect(attempts).toEqual(["checkout-request", "checkout-request"]);
  expect(mockRandomUuid).toHaveBeenCalledTimes(1);
  expect(mockTrackPurchase).toHaveBeenCalledWith(
    "customer",
    expect.objectContaining({ price: 5, currency: "USD" }),
  );
  expect(
    await AsyncStorage.getItem(
      "foundation.checkout:customer:product:credits:pm_saved",
    ),
  ).toBeNull();
});

test("successful bank authentication still waits for Foundation fulfillment", async () => {
  settled = { status: "SUCCEEDED", awaitingFulfillment: true };
  show();
  fireEvent.press(screen.getByRole("button", { name: "Buy" }));
  expect(
    await screen.findByText("The purchase is awaiting payment confirmation."),
  ).toBeTruthy();
  expect(mockTrackPurchase).not.toHaveBeenCalled();
  expect(
    await AsyncStorage.getItem(
      "foundation.checkout:customer:product:credits:pm_saved",
    ),
  ).toBe("checkout-request");
});
