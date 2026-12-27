import { expect, test } from '@playwright/test';
import { adminSession, api, createBillingAdmin, PASSWORD, registerCustomer, SANDBOX_TOTP_SECRET, totp } from './backend';

// Calls the backend directly. The panel hides what a role may not do, but only the
// backend protects it: these tests fail if that protection is missing.

type Actor = { token: string | null; secret: string; id: string };
type Operation = (actor: Actor) => Promise<number>;

const ACTORS = ['nobody', 'customer', 'adminByCustomerLogin', 'adminBeforeMfa', 'SUPPORT', 'BILLING', 'SUPER_ADMIN'] as const;
let actors: Record<(typeof ACTORS)[number], Actor>;
let customerId: string;
let superAdminId: string;
let planId: string;
let productId: string;

const send = async (method: string, path: string, actor: Actor, body?: Record<string, unknown>) =>
  (await api(method, path, actor.token, body)).status;
const withCode = (actor: Actor, body: Record<string, unknown>) => ({ ...body, mfaCode: totp(actor.secret) });
const user = (id: string) => `/api/admin/users/${id}`;

/** Allowed roles in the order SUPPORT, BILLING, SUPER_ADMIN. Everybody else is always refused. */
const OPERATIONS: [string, [boolean, boolean, boolean], Operation][] = [
  ['list users', [true, true, true], (actor) => send('GET', '/api/admin/users', actor)],
  ['read a user', [true, true, true], (actor) => send('GET', user(customerId), actor)],
  ['read the catalog', [true, true, true], (actor) => send('GET', '/api/admin/products', actor)],
  ['edit a customer profile', [true, true, true], (actor) => send('PATCH', user(customerId), actor, { bio: 'x' })],
  ['edit a staff profile', [false, false, true], (actor) => send('PATCH', user(superAdminId), actor, { bio: 'x' })],
  ['set credits', [false, true, true], (actor) => send('PATCH', user(customerId), actor, withCode(actor, { credits: 5 }))],
  ['set credits without a code', [false, false, false], (actor) => send('PATCH', user(customerId), actor, { credits: 5 })],
  ['grant a subscription', [false, true, true], (actor) => send('POST', `${user(customerId)}/subscriptions`, actor, withCode(actor, { planId, hours: 1 }))],
  ['grant a purchase', [false, true, true], (actor) => send('POST', `${user(customerId)}/purchases`, actor, withCode(actor, { productId, quantity: 1 }))],
  ['change an email', [false, false, true], (actor) => send('PATCH', user(customerId), actor, withCode(actor, { email: `moved-${Date.now()}@example.com` }))],
  ['disable a user', [false, false, true], (actor) => send('PATCH', user(customerId), actor, withCode(actor, { status: 'INACTIVE' }))],
  ['make somebody an admin', [false, false, true], (actor) => send('PATCH', user(customerId), actor, withCode(actor, { isStaff: true, adminRole: 'SUPPORT' }))],
  ['raise the own role', [false, false, true], (actor) => send('PATCH', user(actor.id), actor, withCode(actor, { adminRole: 'SUPER_ADMIN' }))],
  ['grant a subscription to staff', [false, false, true], (actor) => send('POST', `${user(superAdminId)}/subscriptions`, actor, withCode(actor, { planId, hours: 1 }))],
  ['grant a purchase to staff', [false, false, true], (actor) => send('POST', `${user(superAdminId)}/purchases`, actor, withCode(actor, { productId, quantity: 1 }))],
  ['create a plan', [false, true, true], (actor) => send('POST', '/api/admin/subscription-plans', actor, withCode(actor, { name: 'E2E', priceCents: 1, interval: 'MONTH' }))],
  ['edit a plan', [false, true, true], (actor) => send('PATCH', `/api/admin/subscription-plans/${planId}`, actor, withCode(actor, { description: 'x' }))],
  ['create a product', [false, true, true], (actor) => send('POST', '/api/admin/products', actor, withCode(actor, { name: 'E2E', priceCents: 1 }))],
  ['edit a product', [false, true, true], (actor) => send('PATCH', `/api/admin/products/${productId}`, actor, withCode(actor, { description: 'x' }))],
];

test.beforeAll(async () => {
  const boss = await adminSession('admin@example.com');
  const support = await adminSession('support@example.com');
  const billing = await createBillingAdmin();
  const outsider = await registerCustomer('Outsider');
  const customerLogin = await api('POST', '/api/auth/login', null, { email: 'admin@example.com', password: PASSWORD });

  customerId = (await registerCustomer('Target')).id;
  superAdminId = boss.id;
  planId = (await api('GET', '/api/admin/subscription-plans', boss.token)).body[0].id;
  productId = (await api('GET', '/api/admin/products', boss.token)).body[0].id;
  actors = {
    nobody: { token: null, secret: SANDBOX_TOTP_SECRET, id: customerId },
    customer: { ...outsider, secret: SANDBOX_TOTP_SECRET },
    adminByCustomerLogin: { ...boss, token: customerLogin.body.access },
    adminBeforeMfa: { ...billing.session, token: billing.tokenBeforeMfa },
    SUPPORT: support,
    BILLING: billing.session,
    SUPER_ADMIN: boss,
  };
});

for (const [name, [support, billing, superAdmin], run] of OPERATIONS) {
  test(`backend decides who may ${name}`, async () => {
    const allowed: Record<string, boolean> = { SUPPORT: support, BILLING: billing, SUPER_ADMIN: superAdmin };
    const answers: Record<string, string> = {};
    const expected: Record<string, string> = {};

    // In this order the refused actors come first, before the target is changed.
    for (const actor of ACTORS) {
      const status = await run(actors[actor]);
      answers[actor] = status >= 200 && status < 300 ? 'allowed' : String(status);
      expected[actor] = allowed[actor] ? 'allowed' : actor === 'nobody' ? '401' : '403';
    }

    expect(answers).toEqual(expected);
  });
}

test('one customer cannot read another through the customer API', async () => {
  const outsider = actors.customer;
  const own = await api('GET', '/api/users/me', outsider.token);
  const other = await api('GET', `/api/users/${customerId}`, outsider.token);

  expect(own.body.id ?? own.body.user?.id).toBe(outsider.id);
  expect(JSON.stringify(other.body)).not.toContain('target-');
});
