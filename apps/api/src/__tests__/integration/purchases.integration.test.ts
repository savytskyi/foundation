import { IapProductService } from '../../services/iapProductService';
import { StripeService } from '../../services/stripeService';
import { resetStripe, state } from './fakeStripe';
import { auth, makeUser, newApp, prisma, request, reset, stubEmail, uuid } from './helpers';

jest.mock('stripe', () => ({ __esModule: true, default: jest.requireActual('./fakeStripe').default }));

let app: any; let user: any;
const HOUR = 60 * 60 * 1000;
const service = IapProductService.prototype as any;

beforeEach(async () => {
  await reset(); resetStripe(); stubEmail();
  app = await newApp();
  user = await makeUser({ stripeCustomerId: 'cus_u' });
  state.pms.set('pm_u', 'cus_u');
  await prisma.paymentMethod.create({ data: { userId: user.id, stripePaymentMethodId: 'pm_u', type: 'CARD' } });
});
afterEach(() => jest.restoreAllMocks());

const buy = (productId: string, requestId = uuid()) => request(app).post('/api/products/purchase-with-stripe')
  .set('Authorization', auth(user)).send({ productId, stripeProductId: productId, paymentMethodId: 'pm_u', requestId });
const credits = async () => (await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).credits;
const purchases = () => prisma.oneTimePurchase.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } });
const charges = () => state.calls.filter((call: any) => call[0] === 'paymentIntents.create').length;

/** The process dies right after Stripe created the payment, or before that. */
async function crashedPurchase(intentStatus?: string, age = HOUR) {
  const date = new Date(Date.now() - age);
  const purchase = await prisma.oneTimePurchase.create({ data: {
    userId: user.id, productId: 'premium_package', amountCents: 999, currency: 'USD', status: 'PENDING', provider: 'STRIPE', createdAt: date } });
  await prisma.$executeRaw`UPDATE "OneTimePurchase" SET "updatedAt" = ${date} WHERE "id" = ${purchase.id}`;
  if (intentStatus) state.pis.set('pi_lost', { id: 'pi_lost', status: intentStatus, customer: 'cus_u', metadata: { purchaseId: purchase.id } });
}

it('gives credits once when the webhook completes the purchase and the request then fails', async () => {
  jest.spyOn(service, 'markStripeOneTimePurchaseRequestHasStripeId').mockImplementationOnce(async function (this: any, ...args: any[]) {
    const [purchase] = await purchases();
    await this.fulfillStripePurchase(args[1], purchase.id);
    throw new Error('connection lost');
  });
  const requestId = uuid();
  expect((await buy('credits', requestId)).status).toBe(500);
  expect([(await purchases())[0].status, await credits()]).toEqual(['SUCCEEDED', 10]);

  expect((await buy('credits', requestId)).status).toBe(201);
  expect([await credits(), charges(), (await purchases()).length]).toEqual([10, 1, 1]);
});

it('can buy again after a crash before the payment was created', async () => {
  await crashedPurchase();
  expect((await buy('premium_package')).status).toBe(201);
  expect((await purchases()).map((p) => p.status)).toEqual(['FAILED', 'SUCCEEDED']);
});

it('waits while an earlier attempt may still be on its way to Stripe', async () => {
  await crashedPurchase(undefined, 1000);
  const response = await buy('premium_package');
  expect([response.status, response.body.code, charges()]).toEqual([409, 'REQUEST_IN_PROGRESS', 0]);
});

it('delivers a payment whose answer was lost instead of charging again', async () => {
  await crashedPurchase('succeeded');
  expect((await buy('premium_package')).status).toBe(409);
  expect([(await purchases()).map((p) => p.status), charges()]).toEqual([['SUCCEEDED'], 0]);
});

it('does not charge again while the bank is still deciding', async () => {
  await crashedPurchase('processing');
  await prisma.oneTimePurchase.updateMany({ data: { status: 'FAILED' } });
  const response = await buy('premium_package');
  expect([response.status, response.body.code, charges()]).toEqual([409, 'REQUEST_IN_PROGRESS', 0]);
});

it('cancels a declined payment before it charges again, so it cannot be paid later', async () => {
  await crashedPurchase('requires_payment_method');
  await prisma.oneTimePurchase.updateMany({ data: { status: 'FAILED', stripePaymentIntentId: 'pi_lost' } });
  expect((await buy('premium_package')).status).toBe(201);
  expect(state.canceled).toEqual(['pi_lost']);
});

it('refuses to resume a failed request for something bought in the meantime', async () => {
  const requestId = uuid();
  jest.spyOn(StripeService.prototype, 'createPaymentIntent').mockRejectedValueOnce(new Error('timeout'));
  expect((await buy('premium_package', requestId)).status).toBe(500);
  expect((await buy('premium_package')).status).toBe(201);
  expect((await buy('premium_package', requestId)).status).toBe(409);
  expect(charges()).toBe(1);
});

it('answers 404 for the purchase of somebody else', async () => {
  const other = await makeUser();
  const purchase = await prisma.oneTimePurchase.create({ data: { userId: other.id, productId: 'credits', amountCents: 99, currency: 'USD', status: 'PENDING', provider: 'STRIPE' } });
  const response = await request(app).post('/api/products/finalize-stripe-purchase').set('Authorization', auth(user)).send({ purchaseId: purchase.id });
  expect(response.status).toBe(404);
});

it('removes a card that Stripe has already detached', async () => {
  state.pms.delete('pm_u');
  const card = await prisma.paymentMethod.findFirstOrThrow({ where: { userId: user.id } });
  expect((await request(app).delete(`/api/payments/payment-methods/${card.id}`).set('Authorization', auth(user))).status).toBe(204);
});
