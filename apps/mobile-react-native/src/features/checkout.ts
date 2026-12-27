import AsyncStorage from "@react-native-async-storage/async-storage";
import { useStripe } from "@stripe/stripe-react-native";
import { useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useState } from "react";
import type { Payment, Plan, Product } from "../api/models";
import { api } from "../api/operations";
import { config } from "../config";
import { trackStripePurchase } from "../native/analytics";
import { ApiError } from "../session/client";
import { useSession } from "../session/provider";
import { useAction } from "../ui/use-action";
import { usePrivacy } from "./privacy";

// Stripe's native SetupIntent flow derives this URL from the configured scheme.
export const stripeReturnUrl = config.scheme + "://safepay";

const noDecimals = new Set(
  "BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF VND VUV XAF XOF XPF".split(" "),
);
const threeDecimals = new Set("BHD JOD KWD OMR TND".split(" "));
export function currencyDecimals(code: string) {
  return noDecimals.has(code) ? 0 : threeDecimals.has(code) ? 3 : 2;
}

const activeAttempts = new Set<string>();

export function useCheckout() {
  const { client, generation, user } = useSession();
  const stripe = useStripe();
  const privacy = usePrivacy();
  const cache = useQueryClient();
  const action = useAction();
  const [notice, setNotice] = useState("");
  async function stripeRequest(
    kind: string,
    id: string,
    methodId: string,
    work: (requestId: string) => Promise<void>,
  ) {
    if (!user || !config.stripeKey)
      throw new ApiError("Card payments are unavailable.", 0);
    const key = ["foundation.checkout", user.id, kind, id, methodId].join(":");
    if (activeAttempts.has(key))
      throw new ApiError("A payment is already in progress.", 0);
    activeAttempts.add(key);
    try {
      const requestId =
        (await AsyncStorage.getItem(key)) ?? Crypto.randomUUID();
      await AsyncStorage.setItem(key, requestId);
      client.check(generation);
      await work(requestId);
      await AsyncStorage.removeItem(key);
    } catch (error) {
      if (
        error instanceof ApiError &&
        ([400, 403, 404, 422].includes(error.status) ||
          ["OFFER_CHANGED", "PAYMENT_FAILED"].includes(error.code ?? ""))
      ) {
        await AsyncStorage.removeItem(key);
      }
      throw error;
    } finally {
      activeAttempts.delete(key);
    }
  }

  async function confirm(
    secret?: string | null,
    status?: string | null,
    paymentMethodId?: string,
  ) {
    if (!secret) return;
    client.check(generation);
    const result =
      status === "requires_action"
        ? await stripe.handleNextAction(secret, stripeReturnUrl)
        : paymentMethodId &&
            (status == null || status === "requires_confirmation")
          ? await stripe.confirmPayment(secret, {
              paymentMethodType: "Card",
              paymentMethodData: { paymentMethodId },
            })
          : undefined;
    client.check(generation);
    if (result?.error) {
      const canceled = result.error.code === "Canceled";
      throw new ApiError(
        canceled
          ? "Payment authentication canceled."
          : (result.error.localizedMessage ?? result.error.message),
        0,
        canceled ? "CANCELED" : undefined,
      );
    }
    return result?.paymentIntent;
  }

  function run(work: () => Promise<void | string>, success = "") {
    setNotice("");
    void action.run(async () => {
      try {
        const message = await work();
        setNotice(message ?? success);
      } catch (error) {
        if (
          error instanceof ApiError &&
          ["CANCELED", "PENDING"].includes(error.code ?? "")
        )
          setNotice(error.message);
        else throw error;
      } finally {
        await Promise.all(
          [api.subscriptions, api.products, api.credits, api.premium].map(
            (operation) =>
              cache.invalidateQueries({
                queryKey: ["account", generation, operation.path],
              }),
          ),
        );
      }
    });
  }

  const subscribe = (plan: Plan, method: Payment) =>
    stripeRequest(
      "subscription",
      plan.id,
      method.stripePaymentMethodId!,
      async (requestId) => {
        const result = await client.request(api.subscribeStripe, {
          generation,
          body: {
            planId: plan.id,
            paymentMethodId: method.stripePaymentMethodId,
            requestId,
            offerRevision: plan.offerRevision ?? undefined,
            ...privacy.billingFields(),
          },
        });
        if (result.paymentIntentStatus === "requires_payment_method")
          throw new ApiError(
            "Choose a valid payment method and try again.",
            0,
            "PAYMENT_FAILED",
          );
        const intent = await confirm(
          result.paymentIntentClientSecret,
          result.paymentIntentStatus,
          method.stripePaymentMethodId!,
        );
        const settled = await client.request(api.subscription, {
          generation,
          params: { id: result.subscription.id },
        });
        if (!settled.isEntitled)
          throw new ApiError(
            "The subscription is awaiting payment confirmation.",
            0,
            "PENDING",
          );
        const amount =
          result.paidInvoiceAmount ??
          (intent?.status === "Succeeded" && Number.isSafeInteger(intent.amount)
            ? {
                amountCents: intent.amount,
                currency: intent.currency.toUpperCase(),
              }
            : undefined);
        if (
          user &&
          result.subscriptionAction === "created" &&
          settled.status !== "TRIALING" &&
          amount &&
          amount.amountCents > 0 &&
          /^[A-Z]{3}$/.test(amount.currency)
        ) {
          trackStripePurchase(user.id, {
            product_id: plan.id,
            product_name: plan.name,
            purchase_kind: "subscription",
            price_cents: amount.amountCents,
            price: amount.amountCents / 10 ** currencyDecimals(amount.currency),
            currency: amount.currency,
            duration: plan.interval.toLowerCase(),
            plan_id: plan.id,
            subscription_id: settled.id,
          });
        }
      },
    );

  const purchase = (product: Product, method: Payment) =>
    stripeRequest(
      "product",
      product.id,
      method.stripePaymentMethodId!,
      async (requestId) => {
        const result = await client.request(api.purchaseStripe, {
          generation,
          body: {
            productId: product.id,
            paymentMethodId: method.stripePaymentMethodId,
            requestId,
            stripeProductId: product.stripeProductId ?? undefined,
            offerRevision: product.offerRevision ?? undefined,
            ...privacy.billingFields(),
          },
        });
        if (result.paymentIntentStatus === "requires_payment_method")
          throw new ApiError(
            "Choose a valid payment method and try again.",
            0,
            "PAYMENT_FAILED",
          );
        await confirm(
          result.paymentIntentClientSecret,
          result.paymentIntentStatus,
        );
        const settled = await client.request(api.finalizeStripe, {
          generation,
          body: { purchaseId: result.purchase.id },
        });
        if (
          settled.purchase.paymentAccessRevoked ||
          settled.purchase.status === "REFUNDED" ||
          settled.purchase.status === "FAILED"
        ) {
          throw new ApiError(
            "The payment did not provide access to this item.",
            0,
            "PAYMENT_FAILED",
          );
        }
        if (
          settled.purchase.status !== "SUCCEEDED" ||
          settled.purchase.awaitingFulfillment
        ) {
          throw new ApiError(
            "The purchase is awaiting payment confirmation.",
            0,
            "PENDING",
          );
        }
        const currency = settled.purchase.currency ?? product.currency;
        const amount = settled.purchase.amountCents ?? product.priceCents;
        if (user && /^[A-Z]{3}$/.test(currency))
          trackStripePurchase(user.id, {
            product_id: product.id,
            product_name: product.name,
            purchase_kind: "one_time",
            price_cents: amount,
            price: amount / 10 ** currencyDecimals(currency),
            currency,
            is_consumable: product.isConsumable,
            value: product.value,
          });
      },
    );

  return { ...action, run, notice, subscribe, purchase };
}
