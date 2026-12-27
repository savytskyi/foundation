/** @jest-environment node */
import { expect, it } from "@jest/globals";
import openapi from "@saas-template/contracts/openapi.json";
import fixtures from "@saas-template/contracts/response-fixtures.json";
import { api, documents } from "../src/api/operations";

it("describes the 61 mobile operations and resolves each published method in OpenAPI", () => {
  const routes = new Set<string>();
  const all = [
    ...Object.values(api),
    ...Object.values(documents).map((path) => ({ method: "GET", path })),
  ];
  for (const { method, path } of all) {
    const shape = path.replace(/:[a-zA-Z]+/g, "PARAM");
    expect(routes.has(method + " " + shape)).toBe(false);
    routes.add(method + " " + shape);
    if (path === api.debugPush.path) continue;
    const upstream = Object.entries(openapi.paths).find(
      ([key]) =>
        key.replace(/\{[^}]+\}/g, "PARAM").replace(/\/$/, "") === shape,
    );
    expect(upstream?.[0]).toBeDefined();
    expect(upstream?.[1]).toHaveProperty(method.toLowerCase());
  }
  expect(routes.size).toBe(61);
  expect(new Set(all.map(({ path }) => path)).size).toBe(58);
});

it("decodes shared account and billing fixtures", () => {
  expect(api.login.schema.parse(fixtures.mobileSession).refresh).toBe(
    "new-refresh",
  );
  expect(
    api.subscribeStripe.schema.parse(fixtures.stripeSubscription).subscription
      .isEntitled,
  ).toBe(true);
  expect(
    api.subscription.schema.parse(fixtures.subscriptionDetail).isEntitled,
  ).toBe(false);
  expect(
    api.products.schema.parse(fixtures.customerProducts)[0]?.offerRevision,
  ).toBe(1);
  expect(
    api.purchaseStripe.schema.parse(fixtures.stripePurchase)
      .paymentIntentStatus,
  ).toBe("requires_action");
  expect(
    api.finalizeStripe.schema.parse(fixtures.finalizedPurchase).purchase.status,
  ).toBe("SUCCEEDED");
  expect(
    api.syncPurchases.schema.parse(fixtures.iapSync).iapSync.failures[0]
      ?.retryable,
  ).toBe(true);
  expect(
    api.addPayment.schema.parse(fixtures.defaultPaymentMethod),
  ).toMatchObject({ expiryMonth: 12, expiryYear: 2040 });
});

it("accepts the mobile FAQ legacy envelope and rejects unexpected answers", () => {
  const faq = {
    id: "faq",
    question: "Can I choose a mobile client?",
    answer: "Yes.",
  };
  expect(api.faqs.schema.parse({ faqs: [faq] })).toEqual([faq]);
  expect(api.faqs.schema.parse([faq])).toEqual([faq]);
  expect(api.faqs.schema.safeParse({ faqs: true }).success).toBe(false);
});
