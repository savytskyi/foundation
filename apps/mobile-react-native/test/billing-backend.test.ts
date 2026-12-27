import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { api } from "../src/api/operations";
import { SessionClient } from "../src/session/client";

const origin = process.env.FOUNDATION_SANDBOX_URL;

it.skipIf(!origin)(
  "adds and manages cards through Express with the sandbox Stripe adapter",
  async () => {
    const url = new URL(origin!);
    expect(["localhost", "127.0.0.1"]).toContain(url.hostname);
    const client = new SessionClient(url.origin, {
      read: async () => null,
      write: async () => undefined,
    });
    const password = "mobile-test-password-23";
    const identity = await client.request(api.register, {
      body: {
        name: "Billing fixture",
        email: "billing-" + randomUUID() + "@example.com",
        password,
      },
    });
    await client.signIn(identity, 0);
    try {
      expect((await client.request(api.setupIntent)).clientSecret).toMatch(
        /^seti_/,
      );
      const record = await client.request(api.addPayment, {
        body: {
          paymentMethodId: "pm_mobile" + randomUUID().replaceAll("-", ""),
          makeDefault: false,
        },
      });
      expect(record.last4).toBe("4242");
      await client.request(api.defaultPayment, { params: { id: record.id } });
      expect(await client.request(api.paymentMethods)).toMatchObject([
        { id: record.id, isDefault: true },
      ]);
      await client.request(api.removePayment, { params: { id: record.id } });
      expect(await client.request(api.paymentMethods)).toEqual([]);
    } finally {
      await client.request(api.deleteAccount, { body: { password } });
      await client.retire(1);
    }
  },
  30_000,
);

it.skipIf(!(origin && process.env.FOUNDATION_BILLING_SANDBOX))(
  "settles a seeded product checkout once across retries",
  async () => {
    const url = new URL(origin!);
    expect(["localhost", "127.0.0.1"]).toContain(url.hostname);
    const client = new SessionClient(url.origin, {
      read: async () => null,
      write: async () => undefined,
    });
    const identity = await client.request(api.login, {
      body: { email: "customer@example.com", password: "sandbox-password" },
    });
    await client.signIn(identity, 0);
    const credits = (await client.request(api.credits)).credits;
    const product = (await client.request(api.products)).find(
      (candidate) => candidate.id === "credits",
    );
    expect(product?.stripeProductId).toBeTruthy();
    const body = {
      productId: product!.id,
      stripeProductId: product!.stripeProductId,
      offerRevision: product!.offerRevision ?? undefined,
      paymentMethodId: "pm_sandbox",
      requestId: randomUUID(),
    };
    const checkout = await client.request(api.purchaseStripe, { body });
    const purchaseId = checkout.purchase.id;
    expect(
      (await client.request(api.purchaseStripe, { body })).purchase.id,
    ).toBe(purchaseId);
    const settled = await client.request(api.finalizeStripe, {
      body: { purchaseId },
    });
    expect(settled.purchase.status).toBe("SUCCEEDED");
    expect((await client.request(api.credits)).credits).toBe(
      credits + product!.value,
    );
  },
  30_000,
);
