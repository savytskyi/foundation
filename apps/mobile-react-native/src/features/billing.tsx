import { useNavigation } from "@react-navigation/native";
import { CardField, useStripe } from "@stripe/stripe-react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ProductOrSubscription } from "expo-iap";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Alert,
  AppState,
  Linking,
  Platform,
  RefreshControl,
  View,
} from "react-native";
import { api } from "../api/operations";
import type { Payment, Plan, Product } from "../api/models";
import { config } from "../config";
import type { AppNavigation } from "../navigation/types";
import { trackCardAdded } from "../native/analytics";
import {
  StorePurchases,
  googleOffer,
  nativePrice,
  storeSku,
} from "../native/purchases";
import { ApiError } from "../session/client";
import { useSession } from "../session/provider";
import { useAccountQuery } from "../session/query";
import {
  Button,
  Card,
  Check,
  Copy,
  Failure,
  FeaturePanel,
  Loading,
  Page,
} from "../ui/components";
import { Icon } from "../ui/icon";
import { useTheme } from "../ui/theme";
import { useAction } from "../ui/use-action";
import { currencyDecimals, useCheckout } from "./checkout";
import { usePrivacy } from "./privacy";

const emptyPlans: Plan[] = [];
const emptyProducts: Product[] = [];
const BillingContext = createContext<StorePurchases | undefined>(undefined);
const manageableQuery = { query: { includeManageable: true } };

export function BillingProvider({ children }: { children: ReactNode }) {
  const { client, generation, user } = useSession();
  const id = user?.id;
  const privacy = usePrivacy();
  const cache = useQueryClient();
  const plans = useAccountQuery(api.plans, {}, config.billing);
  const products = useAccountQuery(api.products, {}, config.billing);
  const billingFields = useRef(privacy.billingFields);
  billingFields.current = privacy.billingFields;
  const catalog = useRef({ plans: emptyPlans, products: emptyProducts });
  catalog.current = {
    plans: plans.data ?? emptyPlans,
    products: products.data ?? emptyProducts,
  };
  const native = useMemo(
    () =>
      config.billing && id
        ? new StorePurchases(
            client,
            generation,
            id,
            () => catalog.current,
            () => billingFields.current(),
            () => {
              for (const operation of [
                api.subscriptions,
                api.products,
                api.credits,
                api.premium,
              ]) {
                void cache.invalidateQueries({
                  queryKey: ["account", generation, operation.path],
                });
              }
            },
          )
        : undefined,
    [cache, client, generation, id],
  );
  const lastSync = useRef(0);

  useEffect(() => {
    if (!native) return;
    return () => {
      void native.close();
    };
  }, [native]);

  useEffect(() => {
    if (!native) return;
    const sync = () => {
      if (Date.now() - lastSync.current < 60_000) return;
      lastSync.current = Date.now();
      void native.restore().catch(() => undefined);
    };
    lastSync.current = 0;
    if (plans.data || products.data) sync();
    const listener = AppState.addEventListener("change", (status) => {
      if (status === "active") sync();
    });
    return () => listener.remove();
  }, [native, Boolean(plans.data), Boolean(products.data)]);

  return (
    <BillingContext.Provider value={native}>{children}</BillingContext.Provider>
  );
}

function useNativeCatalog(items: (Plan | Product)[], subscription: boolean) {
  const native = useContext(BillingContext);
  const { generation } = useSession();
  const catalog = useQuery({
    queryKey: [
      "account",
      generation,
      "nativeCatalog",
      subscription,
      items.map(storeSku),
    ],
    queryFn: () => native?.load(items, subscription) ?? Promise.resolve([]),
    enabled: Boolean(native && items.some(storeSku)),
    retry: false,
    staleTime: 60_000,
  });
  return {
    native,
    listing: (item: Plan | Product) =>
      catalog.data?.find((entry) => entry.id === storeSku(item)),
  };
}

function cardForCheckout(methods: Payment[] | undefined) {
  const usable = methods?.filter(
    (item) => item.stripePaymentMethodId && item.type.toLowerCase() === "card",
  );
  return usable?.find((item) => item.isDefault) ?? usable?.[0];
}

function availableNative(listing: ProductOrSubscription | undefined) {
  return (
    listing &&
    (listing.type !== "subs" ||
      Platform.OS !== "android" ||
      Boolean(googleOffer(listing)?.offerTokenAndroid))
  );
}

function price(amount: number, currency: string) {
  const code = currency.trim().toUpperCase() || "USD";
  const decimals = currencyDecimals(code);
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(amount / 10 ** decimals);
  } catch {
    return (amount / 10 ** decimals).toFixed(decimals) + " " + code;
  }
}

function PaymentSummary({ payment }: { payment: Payment }) {
  return (
    <Copy>
      {(payment.brand ?? "Card").toUpperCase()} •••• {payment.last4 ?? "—"}
      {payment.expiryMonth && payment.expiryYear
        ? " · " +
          String(payment.expiryMonth).padStart(2, "0") +
          "/" +
          String(payment.expiryYear).slice(-2)
        : ""}
      {payment.isDefault ? " · Default" : ""}
    </Copy>
  );
}

function manageStore(provider: string) {
  const url =
    provider === "APPLE"
      ? "https://apps.apple.com/account/subscriptions"
      : "https://play.google.com/store/account/subscriptions?package=" +
        encodeURIComponent(config.androidPackage);
  return Linking.openURL(url);
}

export function SubscriptionsScreen() {
  const nav = useNavigation<AppNavigation>();
  const theme = useTheme();
  const { client, generation } = useSession();
  const cache = useQueryClient();
  const plans = useAccountQuery(api.plans);
  const subscriptions = useAccountQuery(api.subscriptions, manageableQuery);
  const methods = useAccountQuery(api.paymentMethods);
  const { native, listing } = useNativeCatalog(plans.data ?? emptyPlans, true);
  const checkout = useCheckout();
  const card = cardForCheckout(methods.data);
  const refresh = () =>
    void cache.invalidateQueries({ queryKey: ["account", generation] });
  const current = subscriptions.data ?? [];
  const active = current.some((item) => item.isEntitled);
  const billedBy = (provider: string) =>
    current.some(
      (item) =>
        item.provider === provider && (item.isEntitled || item.isManageable),
    );
  return (
    <Page
      refreshControl={
        <RefreshControl
          refreshing={
            plans.isRefetching ||
            subscriptions.isRefetching ||
            methods.isRefetching
          }
          onRefresh={refresh}
        />
      }
    >
      <Card
        style={{ backgroundColor: theme.accent, borderColor: theme.accent }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Icon name="layers-outline" color={theme.primary} size={22} />
          <View style={{ flex: 1 }}>
            <Copy size="headline">Subscription status</Copy>
          </View>
        </View>
        {subscriptions.isPending ? (
          <Loading />
        ) : (
          subscriptions.data && (
            <Copy tone={active ? "success" : "muted"}>
              {active
                ? "You have an active subscription."
                : "You don’t have an active subscription."}
            </Copy>
          )
        )}
        {subscriptions.isError && (
          <Failure
            error={subscriptions.error}
            retry={() => void subscriptions.refetch()}
          />
        )}
        <Button
          kind="secondary"
          label="Refresh subscriptions"
          busy={subscriptions.isRefetching}
          onPress={refresh}
        />
      </Card>
      {checkout.error !== undefined && <Failure error={checkout.error} />}
      {checkout.notice && <Copy>{checkout.notice}</Copy>}
      {current.map((subscription) => {
        const scheduled =
          subscription.isEntitled &&
          (subscription.status === "CANCELED" || subscription.canceledAt);
        const pastDue = subscription.status === "PAST_DUE";
        const renews =
          subscription.provider !== "ADMIN" &&
          !scheduled &&
          ["ACTIVE", "TRIALING"].includes(subscription.status);
        const periodEnd = subscription.currentPeriodEnd
          ? new Date(subscription.currentPeriodEnd).toLocaleDateString()
          : undefined;
        return (
          <Card key={subscription.id}>
            <View
              style={{ flexDirection: "row", alignItems: "center", gap: 9 }}
            >
              <Icon
                name={
                  subscription.isEntitled
                    ? "checkmark-circle-outline"
                    : "time-outline"
                }
                color={subscription.isEntitled ? theme.success : theme.muted}
                size={20}
              />
              <View style={{ flex: 1 }}>
                <Copy size="headline">
                  {subscription.plan?.name ??
                    subscription.planName ??
                    "Subscription"}
                </Copy>
              </View>
            </View>
            <Copy size="label">
              {scheduled
                ? "Scheduled to cancel"
                : subscription.status.replaceAll("_", " ")}{" "}
              · {subscription.provider}
            </Copy>
            <Copy tone="muted">
              {subscription.isEntitled
                ? periodEnd
                  ? (renews ? "Renews on " : "Ends on ") + periodEnd
                  : "Billing period date unavailable."
                : pastDue
                  ? "Access has expired."
                  : periodEnd
                    ? "Ended on " + periodEnd
                    : "Billing period date unavailable."}
            </Copy>
            {pastDue && (
              <Copy>
                {subscription.isEntitled
                  ? "Payment failed. Update your payment method to keep access."
                  : "Payment failed. Pay the outstanding invoice to restore access."}
              </Copy>
            )}
            {subscription.provider === "STRIPE" &&
              (subscription.isManageable ?? subscription.isEntitled) &&
              !scheduled && (
                <Button
                  kind="danger"
                  label="Cancel subscription"
                  disabled={checkout.busy}
                  onPress={() =>
                    Alert.alert(
                      "Cancel subscription?",
                      "You’ll retain access through the end of the current billing period.",
                      [
                        { text: "Keep it", style: "cancel" },
                        {
                          text: "Cancel subscription",
                          style: "destructive",
                          onPress: () =>
                            checkout.run(async () => {
                              await client.request(api.cancelSubscription, {
                                generation,
                                body: { subscriptionId: subscription.id },
                              });
                            }, "Subscription updated."),
                        },
                      ],
                    )
                  }
                />
              )}
            {(subscription.provider === "APPLE" ||
              subscription.provider === "GOOGLE") &&
              (subscription.isManageable ?? subscription.isEntitled) && (
                <Button
                  kind="secondary"
                  label="Manage in store"
                  onPress={() =>
                    void manageStore(subscription.provider).catch(() =>
                      Alert.alert("Unable to open the store"),
                    )
                  }
                />
              )}
          </Card>
        );
      })}
      <Copy size="headline">Available plans</Copy>
      {plans.isPending && <Loading />}
      {plans.isError && (
        <Failure error={plans.error} retry={() => void plans.refetch()} />
      )}
      {plans.data?.length === 0 && (
        <Copy tone="muted">No plans are available.</Copy>
      )}
      {plans.data?.map((plan) => {
        const details = listing(plan);
        const nativeAllowed =
          availableNative(details) &&
          !billedBy("STRIPE") &&
          !billedBy("GOOGLE") &&
          !(billedBy("APPLE") && Platform.OS === "android");
        const stripeAllowed =
          !!(config.stripeKey && card && plan.stripePriceId) &&
          !billedBy("APPLE") &&
          !billedBy("GOOGLE");
        const matching = current.find(
          (item) =>
            item.planId === plan.id && (item.isEntitled || item.isManageable),
        );
        const scheduled =
          matching?.status === "CANCELED" || Boolean(matching?.canceledAt);
        const pastDue =
          matching?.status === "PAST_DUE" && matching.provider === "STRIPE";
        const available =
          !!(nativeAllowed || stripeAllowed) &&
          (!matching || pastDue || (scheduled && stripeAllowed));
        const interval = plan.interval.toLowerCase();
        const count = plan.intervalCount ?? plan.interval_count ?? 1;
        return (
          <Card key={plan.id}>
            <Copy size="headline">{plan.name}</Copy>
            {plan.description && <Copy tone="muted">{plan.description}</Copy>}
            <Copy size="label">
              {nativeAllowed
                ? nativePrice(details)
                : price(plan.priceCents, plan.currency)}{" "}
              / {count === 1 ? interval : count + " " + interval + "s"}
            </Copy>
            <Button
              label={
                pastDue
                  ? "Retry payment"
                  : scheduled && stripeAllowed
                    ? "Resume subscription"
                    : matching
                      ? "Current plan"
                      : "Subscribe"
              }
              disabled={
                !available ||
                checkout.busy ||
                subscriptions.isPending ||
                subscriptions.isError
              }
              onPress={() => {
                if (nativeAllowed && native && details)
                  checkout.run(
                    () => native.buy(plan, details, true),
                    "Subscription confirmed.",
                  );
                else if (stripeAllowed && card)
                  checkout.run(
                    () => checkout.subscribe(plan, card),
                    "Subscription confirmed.",
                  );
              }}
            />
          </Card>
        );
      })}
      <Card>
        <Copy size="headline">Payment methods</Copy>
        {methods.isPending && <Loading />}
        {methods.isError && (
          <Failure error={methods.error} retry={() => void methods.refetch()} />
        )}
        {methods.data?.map((payment) => (
          <PaymentSummary key={payment.id} payment={payment} />
        ))}
        {methods.data?.length === 0 && (
          <Copy tone="muted">No saved payment method.</Copy>
        )}
        <Button
          kind="secondary"
          label="Manage payment methods"
          onPress={() => nav.navigate("Payments")}
        />
      </Card>
      {native && (
        <Button
          kind="secondary"
          label="Restore purchases"
          busy={checkout.busy}
          onPress={() =>
            checkout.run(async () => {
              const result = await native.restore(true);
              return result?.processed
                ? "Purchases restored."
                : "No purchases to restore.";
            })
          }
        />
      )}
    </Page>
  );
}

export function StoreScreen() {
  const { generation } = useSession();
  const theme = useTheme();
  const cache = useQueryClient();
  const products = useAccountQuery(api.products);
  const credits = useAccountQuery(api.credits);
  const premium = useAccountQuery(api.premium);
  const methods = useAccountQuery(api.paymentMethods);
  const { native, listing } = useNativeCatalog(
    products.data ?? emptyProducts,
    false,
  );
  const checkout = useCheckout();
  const card = cardForCheckout(methods.data);
  return (
    <Page
      refreshControl={
        <RefreshControl
          refreshing={
            products.isRefetching ||
            credits.isRefetching ||
            premium.isRefetching
          }
          onRefresh={() =>
            void cache.invalidateQueries({ queryKey: ["account", generation] })
          }
        />
      }
    >
      <FeaturePanel>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Icon name="wallet-outline" color={theme.highlight} size={20} />
          <Copy tone="featureMuted" size="label">
            Your balance
          </Copy>
        </View>
        {credits.isPending || premium.isPending ? (
          <Loading onFeature />
        ) : (
          <>
            {credits.data && (
              <Copy size="display" tone="onFeature">
                {credits.data.credits.toLocaleString()} credits
              </Copy>
            )}
            {premium.data && (
              <View
                style={{
                  alignSelf: "flex-start",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Icon
                  name={
                    premium.data.hasPremiumPack
                      ? "checkmark-circle-outline"
                      : "sparkles-outline"
                  }
                  color={theme.highlight}
                  size={16}
                />
                <Copy tone="onFeature" size="small">
                  {premium.data.hasPremiumPack
                    ? "Premium pack unlocked"
                    : "Premium pack available"}
                </Copy>
              </View>
            )}
          </>
        )}
        {credits.isError && (
          <Failure error={credits.error} retry={() => void credits.refetch()} />
        )}
        {premium.isError && (
          <Failure error={premium.error} retry={() => void premium.refetch()} />
        )}
      </FeaturePanel>
      {checkout.busy && <Loading label="Checking your purchase…" />}
      {checkout.error !== undefined && <Failure error={checkout.error} />}
      {checkout.notice && <Copy>{checkout.notice}</Copy>}
      {products.isPending && <Loading />}
      {products.isError && (
        <Failure error={products.error} retry={() => void products.refetch()} />
      )}
      {products.data?.length === 0 && (
        <Copy tone="muted">No products are available.</Copy>
      )}
      {products.data?.map((product) => {
        const details = listing(product);
        const owned =
          product.isOwned ||
          (!product.isConsumable &&
            premium.data?.hasPremiumPack &&
            ((product.metadata?.purchaseEffect as { kind?: string } | undefined)
              ?.kind === "premium_pack" ||
              product.metadata?.type === "premium_pack"));
        const eligible = Boolean(
          details || (config.stripeKey && card && product.stripeProductId),
        );
        return (
          <Card key={product.id}>
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 10,
              }}
            >
              <View
                style={{
                  backgroundColor: product.isConsumable
                    ? theme.accent
                    : theme.accentWarm,
                  width: 42,
                  height: 42,
                  borderRadius: 14,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon
                  name={
                    product.isConsumable
                      ? "diamond-outline"
                      : "sparkles-outline"
                  }
                  color={theme.primary}
                  size={20}
                />
              </View>
              <View
                style={{ flexGrow: 1, flexShrink: 1, minWidth: 105, gap: 2 }}
              >
                <Copy size="headline">{product.name}</Copy>
                {product.description && (
                  <Copy tone="muted" size="small">
                    {product.description}
                  </Copy>
                )}
              </View>
              <Copy size="label">
                {nativePrice(details) ??
                  price(product.priceCents, product.currency)}
              </Copy>
            </View>
            <Button
              label={owned ? "Owned" : eligible ? "Buy" : "Unavailable"}
              disabled={owned || !eligible || checkout.busy}
              onPress={() => {
                if (native && details)
                  checkout.run(
                    () => native.buy(product, details, false),
                    "Purchase confirmed.",
                  );
                else if (card)
                  checkout.run(
                    () => checkout.purchase(product, card),
                    "Purchase confirmed.",
                  );
              }}
            />
          </Card>
        );
      })}
    </Page>
  );
}

export function PaymentsScreen() {
  const nav = useNavigation<AppNavigation>();
  const { client, generation } = useSession();
  const methods = useAccountQuery(api.paymentMethods);
  const action = useAction();
  return (
    <Page>
      {config.stripeKey ? (
        <Button
          label="Add payment method"
          onPress={() => nav.navigate("AddPayment")}
        />
      ) : (
        <Copy tone="muted">
          Adding cards is unavailable for this deployment.
        </Copy>
      )}
      {methods.isPending && <Loading />}
      {methods.isError && (
        <Failure error={methods.error} retry={() => void methods.refetch()} />
      )}
      {methods.data?.length === 0 && (
        <Copy tone="muted">No payment methods saved.</Copy>
      )}
      {action.error !== undefined && <Failure error={action.error} />}
      {methods.data?.map((payment) => (
        <Card key={payment.id}>
          <PaymentSummary payment={payment} />
          {!payment.isDefault && (
            <Button
              kind="secondary"
              label="Set as default"
              disabled={action.busy}
              onPress={() =>
                void action.run(async () => {
                  await client.request(api.defaultPayment, {
                    generation,
                    params: { id: payment.id },
                  });
                  await methods.refetch();
                })
              }
            />
          )}
          <Button
            kind="danger"
            label="Remove"
            disabled={action.busy}
            onPress={() =>
              Alert.alert(
                "Remove this payment method?",
                "The card will be removed from your account.",
                [
                  { text: "Cancel", style: "cancel" },
                  {
                    text: "Remove",
                    style: "destructive",
                    onPress: () =>
                      void action.run(async () => {
                        await client.request(api.removePayment, {
                          generation,
                          params: { id: payment.id },
                        });
                        await methods.refetch();
                      }),
                  },
                ],
              )
            }
          />
        </Card>
      ))}
    </Page>
  );
}

export function AddPaymentScreen() {
  const nav = useNavigation<AppNavigation>();
  const cache = useQueryClient();
  const { client, generation, user } = useSession();
  const stripe = useStripe();
  const theme = useTheme();
  const [complete, setComplete] = useState(false);
  const [makeDefault, setMakeDefault] = useState(true);
  const [methodId, setMethodId] = useState<string>();
  const action = useAction();
  if (!config.stripeKey)
    return (
      <Page>
        <Copy>Adding cards is unavailable for this deployment.</Copy>
      </Page>
    );
  return (
    <Page form>
      <Copy size="title">Add payment method</Copy>
      <Card>
        {methodId ? (
          <Copy>Card verified. Retry saving it to your account.</Copy>
        ) : (
          <>
            <Copy size="headline">Card details</Copy>
            <Copy tone="muted">
              Stripe securely collects and verifies your card information.
            </Copy>
            <View style={{ minHeight: 52 }}>
              <CardField
                disabled={action.busy}
                postalCodeEnabled
                onCardChange={(details) => setComplete(details.complete)}
                cardStyle={{
                  backgroundColor: theme.surface,
                  textColor: theme.text,
                  placeholderColor: theme.muted,
                  borderColor: theme.border,
                  borderWidth: 1,
                  borderRadius: 10,
                }}
                style={{ height: 52, width: "100%" }}
              />
            </View>
          </>
        )}
        <Check
          label="Set as default payment method"
          checked={makeDefault}
          onChange={setMakeDefault}
        />
      </Card>
      {action.error !== undefined && <Failure error={action.error} />}
      <Button
        label={methodId ? "Retry saving card" : "Save card"}
        disabled={!complete && !methodId}
        busy={action.busy}
        onPress={() =>
          void action.run(async () => {
            let id = methodId;
            if (!id) {
              const setup = await client.request(api.setupIntent, {
                generation,
              });
              const result = await stripe.confirmSetupIntent(
                setup.clientSecret,
                { paymentMethodType: "Card" },
              );
              client.check(generation);
              if (result.error)
                throw new ApiError(
                  result.error.localizedMessage ?? result.error.message,
                  0,
                );
              id = result.setupIntent?.paymentMethodId ?? undefined;
              if (!id || result.setupIntent?.status !== "Succeeded") {
                throw new ApiError("Card setup is awaiting confirmation.", 0);
              }
            }
            try {
              await client.request(api.addPayment, {
                generation,
                body: { paymentMethodId: id, makeDefault },
              });
            } catch (error) {
              client.check(generation);
              const status = error instanceof ApiError ? error.status : 0;
              if ([0, 408, 429].includes(status) || status >= 500) {
                setMethodId(id);
              } else {
                if (methodId) setComplete(false);
                setMethodId(undefined);
              }
              throw error;
            }
            if (user) trackCardAdded(user.id);
            await cache.invalidateQueries({
              queryKey: ["account", generation, api.paymentMethods.path],
            });
            if (nav.canGoBack()) nav.goBack();
            else nav.navigate("Payments");
            Alert.alert("Payment method saved");
          })
        }
      />
    </Page>
  );
}
