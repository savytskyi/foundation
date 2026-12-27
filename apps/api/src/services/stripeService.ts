import { logger } from '../lib/logger';
import Stripe from 'stripe';
import type { PaymentMethod, Prisma, User } from '../lib/prisma';
import prisma, { stripeDatabase } from '../lib/database';
import { lockAccount, requireCurrentSession } from './currentAccount';
import { BadRequestError, ConflictError, NotConfiguredError } from '../lib/errors';

const STRIPE_API_VERSION = '2025-04-30.basil';

// Since 2025-03-31.basil an invoice has no `payment_intent`; asking Stripe to
// expand it is an error. Payments are listed under `payments` instead.
const SUBSCRIPTION_EXPAND = ['latest_invoice.payments', 'latest_invoice.confirmation_secret'];

type StripeClient = InstanceType<typeof Stripe>;
type StripeClientConfig = NonNullable<ConstructorParameters<typeof Stripe>[1]>;
type StripeProduct = Awaited<ReturnType<StripeClient['products']['list']>>['data'][number];
type StripeInvoice = Awaited<ReturnType<StripeClient['invoices']['list']>>['data'][number];
type StripePrice = Awaited<ReturnType<StripeClient['prices']['list']>>['data'][number];
type StripeSetupIntent = Awaited<ReturnType<StripeClient['setupIntents']['create']>>;
type StripeSubscription = Awaited<ReturnType<StripeClient['subscriptions']['create']>>;
type StripeEvent = ReturnType<StripeClient['webhooks']['constructEvent']>;
type StripePaymentIntent = Awaited<ReturnType<StripeClient['paymentIntents']['create']>>;
type StripePaymentIntentCreateParams = Parameters<StripeClient['paymentIntents']['create']>[0];
type StripePaymentMethod = Awaited<ReturnType<StripeClient['paymentMethods']['retrieve']>>;

interface EnsureStripeProductInput {
  currentId?: string | null;
  desiredId: string;
  name: string;
  description?: string | null;
  type: 'good' | 'service';
  metadata?: Record<string, string>;
}

interface EnsureStripeRecurringPriceInput {
  currentId?: string | null;
  productId: string;
  lookupKey: string;
  amountCents: number;
  currency: string;
  interval: 'month' | 'year';
  nickname?: string;
  metadata?: Record<string, string>;
}

interface CreatePaymentIntentOptions {
  idempotencyKey?: string;
  metadata?: Record<string, string>;
}

interface CreateSubscriptionOptions {
  userId: string;
  tokenVersion?: number;
  idempotencyKey?: string;
  metadata?: Record<string, string>;
}

export type StripeInvoiceSummary = {
  id: string;
  number: string | null;
  status: string | null;
  currency: string;
  totalCents: number;
  amountPaidCents: number;
  createdAt: string;
  hostedInvoiceUrl: string | null;
  invoicePdfUrl: string | null;
};

// The default of 80 seconds is longer than the clients and most proxies wait.
const STRIPE_REQUEST_TIMEOUT_MS = 20_000;

// Stripe can remove an idempotency key after 24 hours. Leave margin for clock skew.
export const STRIPE_REQUEST_REPLAY_MS = 23 * 60 * 60 * 1000;

export class StripeService {
  private stripe: StripeClient | null = null;

  private static readonly STRIPE_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

  constructor() {
    const secretKey = process.env.STRIPE_SECRET_KEY;
    if (!secretKey) {
      logger.warn('Stripe secret key not configured. Stripe features are disabled.');
      return;
    }
    this.stripe = new Stripe(secretKey, {
      // Keep the pinned API version stable across SDK updates.
      apiVersion: STRIPE_API_VERSION as StripeClientConfig['apiVersion'],
      timeout: STRIPE_REQUEST_TIMEOUT_MS,
    });
  }

  isConfigured(): boolean {
    return this.stripe !== null;
  }

  private getStripe(): StripeClient {
    if (!this.stripe) {
      throw new NotConfiguredError('Card payments are not available on this server.');
    }
    return this.stripe;
  }

  private isMissingResourceError(error: unknown): boolean {
    const stripeError = error as { code?: string; statusCode?: number; message?: string } | undefined;
    return stripeError?.code === 'resource_missing'
      || stripeError?.statusCode === 404
      || stripeError?.message?.includes('No such') === true;
  }

  private isAlreadyExistsError(error: unknown): boolean {
    const stripeError = error as { code?: string; message?: string } | undefined;
    return stripeError?.code === 'resource_already_exists'
      || stripeError?.message?.toLowerCase().includes('already exists') === true;
  }

  private isPaymentMethodAlreadyAttachedError(error: unknown): boolean {
    const stripeError = error as { code?: string; message?: string } | undefined;
    const message = typeof error === 'string'
      ? error
      : stripeError?.message;
    const normalizedMessage = message?.toLowerCase();

    return stripeError?.code === 'resource_already_exists'
      || normalizedMessage?.includes('already attached') === true
      || normalizedMessage?.includes('already been attached') === true;
  }

  private getPaymentMethodCustomerId(paymentMethod: StripePaymentMethod): string | null {
    const customer = paymentMethod.customer;
    if (!customer) {
      return null;
    }

    return typeof customer === 'string' ? customer : customer.id;
  }

  private assertPaymentMethodBelongsToCustomer(
    paymentMethod: StripePaymentMethod,
    customerId: string,
  ): void {
    const paymentMethodCustomerId = this.getPaymentMethodCustomerId(paymentMethod);

    if (paymentMethodCustomerId === customerId) {
      return;
    }

    if (paymentMethodCustomerId) {
      throw new BadRequestError('Payment method is attached to a different Stripe customer');
    }

    throw new BadRequestError('Payment method is not attached to the Stripe customer');
  }

  private async assertPaymentMethodBelongsToUser(
    userId: string,
    paymentMethodId: string,
  ): Promise<void> {
    const paymentMethod = await prisma.paymentMethod.findFirst({
      where: {
        userId,
        stripePaymentMethodId: paymentMethodId,
      },
      select: { id: true },
    });

    if (!paymentMethod) {
      throw new BadRequestError('Payment method not found for user');
    }
  }

  private async assertPaymentMethodCanBeUsed(
    userId: string,
    customerId: string,
    paymentMethodId: string,
  ): Promise<void> {
    await this.assertPaymentMethodBelongsToUser(userId, paymentMethodId);

    const stripe = this.getStripe();
    const paymentMethod = await stripe.paymentMethods.retrieve(paymentMethodId);
    this.assertPaymentMethodBelongsToCustomer(paymentMethod, customerId);
  }

  private isValidStripeId(id?: string | null): id is string {
    return typeof id === 'string' && StripeService.STRIPE_ID_PATTERN.test(id);
  }

  private async retrieveProductIfExists(productId?: string | null): Promise<StripeProduct | null> {
    if (!this.isValidStripeId(productId)) {
      return null;
    }

    const stripe = this.getStripe();

    try {
      const product = await stripe.products.retrieve(productId);
      if ('deleted' in product && product.deleted) {
        return null;
      }

      return product;
    } catch (error) {
      if (this.isMissingResourceError(error)) {
        return null;
      }

      throw error;
    }
  }

  async retrievePriceIfExists(priceId?: string | null): Promise<StripePrice | null> {
    if (!this.isValidStripeId(priceId)) {
      return null;
    }

    const stripe = this.getStripe();

    try {
      const price = await stripe.prices.retrieve(priceId);
      if ('deleted' in price && price.deleted) {
        return null;
      }

      return price;
    } catch (error) {
      if (this.isMissingResourceError(error)) {
        return null;
      }

      throw error;
    }
  }

  private async findPriceByLookupKey(lookupKey: string): Promise<StripePrice | null> {
    const stripe = this.getStripe();
    const prices = await stripe.prices.list({
      lookup_keys: [lookupKey],
      limit: 10,
    });

    return prices.data[0] ?? null;
  }

  private priceMatchesConfiguration(
    price: StripePrice,
    input: EnsureStripeRecurringPriceInput,
  ): boolean {
    const productId = typeof price.product === 'string' ? price.product : price.product.id;

    return price.active
      && price.unit_amount === input.amountCents
      && price.currency.toLowerCase() === input.currency.toLowerCase()
      && productId === input.productId
      && price.lookup_key === input.lookupKey
      && price.recurring?.interval === input.interval;
  }

  async ensureProduct(input: EnsureStripeProductInput): Promise<StripeProduct> {
    const stripe = this.getStripe();
    const existingProduct = await this.retrieveProductIfExists(input.currentId)
      ?? await this.retrieveProductIfExists(input.desiredId);

    if (existingProduct) {
      return await stripe.products.update(existingProduct.id, {
        active: true,
        name: input.name,
        description: input.description ?? undefined,
        metadata: input.metadata,
      });
    }

    try {
      return await stripe.products.create({
        id: input.desiredId,
        active: true,
        name: input.name,
        description: input.description ?? undefined,
        type: input.type,
        metadata: input.metadata,
      });
    } catch (error) {
      if (!this.isAlreadyExistsError(error)) {
        throw error;
      }

      const recoveredProduct = await this.retrieveProductIfExists(input.desiredId);
      if (!recoveredProduct) {
        throw error;
      }

      return await stripe.products.update(recoveredProduct.id, {
        active: true,
        name: input.name,
        description: input.description ?? undefined,
        metadata: input.metadata,
      });
    }
  }

  async ensureRecurringPrice(input: EnsureStripeRecurringPriceInput): Promise<StripePrice> {
    const stripe = this.getStripe();
    const existingPrice = await this.retrievePriceIfExists(input.currentId)
      ?? await this.findPriceByLookupKey(input.lookupKey);

    if (existingPrice && this.priceMatchesConfiguration(existingPrice, input)) {
      return existingPrice;
    }

    return await stripe.prices.create({
      active: true,
      product: input.productId,
      currency: input.currency.toLowerCase(),
      unit_amount: input.amountCents,
      recurring: {
        interval: input.interval,
      },
      lookup_key: input.lookupKey,
      transfer_lookup_key: true,
      nickname: input.nickname,
      metadata: input.metadata,
    });
  }

  async getOrCreateCustomer(user: User, idempotencyKey?: string): Promise<string> {
    const stripe = this.getStripe();
    const previousCustomerId = user.stripeCustomerId;

    if (previousCustomerId) {
      try {
        // Verify customer exists in Stripe
        const existing = await stripe.customers.retrieve(previousCustomerId);
        if (!('deleted' in existing && existing.deleted)) {
          return previousCustomerId;
        }
      } catch (error) {
        // During an outage a second customer would hide the first one's cards and subscriptions.
        if (!this.isMissingResourceError(error)) {
          throw error;
        }
        logger.warn(`Stripe customer ${previousCustomerId} not found, creating new one`);
      }
    }

    return this.withPaymentAccountLock(user, async (tx, current) => {
      // Another request may have assigned a customer while this request was waiting.
      if (current.stripeCustomerId && current.stripeCustomerId !== previousCustomerId) {
        return current.stripeCustomerId;
      }
      const baseKey = idempotencyKey ?? `stripe_customer:${current.id}`;
      const customer = await stripe.customers.create({
        email: current.email || undefined,
        name: current.name,
        metadata: { userId: current.id },
      }, {
        idempotencyKey: previousCustomerId ? `${baseKey}:replace:${previousCustomerId}` : baseKey,
        maxNetworkRetries: 0,
      });
      await tx.user.update({ where: { id: current.id }, data: { stripeCustomerId: customer.id } });
      return customer.id;
    });
  }

  async createSetupIntent(user: User): Promise<StripeSetupIntent> {
    const customerId = await this.getOrCreateCustomer(user);
    const stripe = this.getStripe();

    return await stripe.setupIntents.create({
      customer: customerId,
      payment_method_types: ['card'],
      usage: 'off_session',
    });
  }

  async attachPaymentMethod(
    user: User,
    paymentMethodId: string,
    makeDefault: boolean = false
  ): Promise<any> {
    const customerId = await this.getOrCreateCustomer(user);
    const stripe = this.getStripe();

    // Attach payment method to customer
    try {
      await stripe.paymentMethods.attach(paymentMethodId, {
        customer: customerId,
      });
    } catch (error) {
      if (!this.isPaymentMethodAlreadyAttachedError(error)) {
        throw error;
      }
    }

    // Get payment method details
    const paymentMethod = await stripe.paymentMethods.retrieve(paymentMethodId);
    this.assertPaymentMethodBelongsToCustomer(paymentMethod, customerId);

    const mappedType = this.mapPaymentMethodType(paymentMethod.type);
    const existingPaymentMethod = await prisma.paymentMethod.findUnique({
      where: {stripePaymentMethodId: paymentMethodId},
      select: {id: true, userId: true},
    });

    if (existingPaymentMethod && existingPaymentMethod.userId !== user.id) {
      throw new BadRequestError('Payment method is already saved for a different user');
    }

    const paymentMethodData = {
      type: mappedType,
      provider: 'stripe',
      last4: paymentMethod.card?.last4,
      expMonth: paymentMethod.card?.exp_month,
      expYear: paymentMethod.card?.exp_year,
      brand: paymentMethod.card?.brand,
    };

    // Save to database idempotently; Stripe payment method IDs are globally unique.
    const dbPaymentMethod = await this.withPaymentAccountLock(user, async (tx) => {
      const method = await tx.paymentMethod.upsert({
        where: {stripePaymentMethodId: paymentMethodId},
        create: {
          ...paymentMethodData,
          userId: user.id,
          stripePaymentMethodId: paymentMethodId,
          isDefault: false,
        },
        update: paymentMethodData,
      });

      if (method.userId !== user.id) {
        throw new BadRequestError('Payment method is already saved for a different user');
      }

      return method;
    });

    if (!makeDefault) return dbPaymentMethod;
    await this.writeCustomerDefault(user, customerId, paymentMethodId);
    return prisma.paymentMethod.findUniqueOrThrow({ where: { id: dbPaymentMethod.id } });
  }

  private async withPaymentAccountLock<T>(
    user: Pick<User, 'id' | 'tokenVersion'>,
    operation: (tx: Prisma.TransactionClient, current: User) => Promise<T>,
  ): Promise<T> {
    return stripeDatabase.$transaction(async (tx) => {
      const current = requireCurrentSession(await lockAccount(tx, user.id), user.tokenVersion);
      return operation(tx, current);
    }, { timeout: STRIPE_REQUEST_TIMEOUT_MS + 5_000 });
  }

  private async projectDefault(tx: Prisma.TransactionClient, userId: string, id: string | null, preserveLocalDefault = false) {
    await tx.paymentMethod.updateMany({
      where: {
        userId,
        isDefault: true,
        ...(id ? { id: { not: id } } : {}),
        ...(preserveLocalDefault ? { stripePaymentMethodId: { not: null } } : {}),
      },
      data: { isDefault: false },
    });
    if (id) {
      await tx.paymentMethod.update({ where: { id, userId }, data: { isDefault: true } });
    }
    await tx.user.update({ where: { id: userId }, data: { paymentDefaultRevision: { increment: 1 } } });
  }

  private async writeCustomerDefault(user: Pick<User, 'id' | 'tokenVersion'>, customerId: string, paymentMethodId: string): Promise<void> {
    const outcome = await this.withPaymentAccountLock(user, async (tx, current) => {
      if (current.stripeCustomerId !== customerId) throw new ConflictError('The payment account changed. Reload and try again.');
      const method = await tx.paymentMethod.findFirst({
        where: { userId: user.id, stripePaymentMethodId: paymentMethodId },
        select: { id: true },
      });
      if (!method) throw new BadRequestError('Payment method not found for user');

      // Order provider writes across instances. A provider timeout has an uncertain outcome.
      try {
        await this.getStripe().customers.update(customerId, {
          invoice_settings: { default_payment_method: paymentMethodId },
        }, { maxNetworkRetries: 0 });
      } catch (error) {
        await tx.user.update({ where: { id: user.id }, data: { paymentDefaultRevision: { increment: 1 } } });
        return { error };
      }
      await this.projectDefault(tx, user.id, method.id);
      return null;
    });
    if (outcome) throw outcome.error;
  }

  async selectDefaultPaymentMethod(user: User, method: PaymentMethod): Promise<PaymentMethod> {
    if (method.stripePaymentMethodId) {
      await this.setDefaultPaymentMethod(user, method.stripePaymentMethodId);
    } else {
      await this.withPaymentAccountLock(user, (tx) => this.projectDefault(tx, user.id, method.id));
    }
    return prisma.paymentMethod.findUniqueOrThrow({ where: { id: method.id } });
  }

  async reconcileDefaultPaymentMethod(user: User): Promise<void> {
    if (!user.stripeCustomerId || !this.isConfigured()) return;
    const { stripeCustomerId: customerId, paymentDefaultRevision: revision } = user;
    const customer = await this.getStripe().customers.retrieve(customerId, {}, { maxNetworkRetries: 0 })
      .catch((error: unknown) => {
        if (!this.isMissingResourceError(error)) throw error;
        return null;
      });
    const selected = customer && !customer.deleted ? customer.invoice_settings?.default_payment_method : null;
    const stripePaymentMethodId = typeof selected === 'string' ? selected : selected?.id;

    await prisma.$transaction(async (tx) => {
      // Reconciliation can wait for the next read when a writer owns the account lock.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR NO KEY UPDATE SKIP LOCKED
      `;
      const current = requireCurrentSession(await tx.user.findUnique({ where: { id: user.id } }), user.tokenVersion);
      if (!locked.length || current.stripeCustomerId !== customerId || current.paymentDefaultRevision !== revision) return;
      const method = stripePaymentMethodId ? await tx.paymentMethod.findFirst({
        where: { userId: user.id, stripePaymentMethodId },
        select: { id: true },
      }) : null;
      await this.projectDefault(tx, user.id, method?.id ?? null, !stripePaymentMethodId);
    });
  }

  async removePaymentMethod(user: User, id: string): Promise<void> {
    await this.withPaymentAccountLock(user, async (tx) => {
      const method = await tx.paymentMethod.findFirst({ where: { id, userId: user.id } });
      if (!method) return;
      if (method.stripePaymentMethodId) await this.detachPaymentMethod(method.stripePaymentMethodId);
      await tx.paymentMethod.delete({ where: { id } });
      await tx.user.update({ where: { id: user.id }, data: { paymentDefaultRevision: { increment: 1 } } });
    });
  }

  private mapPaymentMethodType(type: string): 'CARD' | 'BANK_ACCOUNT' {
    switch (type) {
      case 'card':
        return 'CARD';
      case 'bank_account':
      case 'us_bank_account':
        return 'BANK_ACCOUNT';
      default:
        return 'CARD';
    }
  }

  async detachPaymentMethod(paymentMethodId: string): Promise<void> {
    const stripe = this.getStripe();
    try {
      await stripe.paymentMethods.detach(paymentMethodId);
    } catch (error) {
      // Already detached, for example by an earlier attempt, is what the caller wanted.
      const current = await stripe.paymentMethods.retrieve(paymentMethodId).catch(() => null);
      if (current ? current.customer : !this.isMissingResourceError(error)) {
        throw error;
      }
    }
  }

  async setDefaultPaymentMethod(
    user: User,
    paymentMethodId: string
  ): Promise<void> {
    const customerId = await this.getOrCreateCustomer(user);
    await this.assertPaymentMethodCanBeUsed(user.id, customerId, paymentMethodId);
    await this.writeCustomerDefault(user, customerId, paymentMethodId);
  }

  async setSubscriptionPaymentMethod(user: User, subscriptionId: string, paymentMethodId: string): Promise<void> {
    await this.setDefaultPaymentMethod(user, paymentMethodId);
    await this.getStripe().subscriptions.update(subscriptionId, {default_payment_method: paymentMethodId});
  }

  async createSubscription(
    customerId: string,
    priceId: string,
    paymentMethodId: string,
    options: CreateSubscriptionOptions,
  ): Promise<StripeSubscription> {
    const stripe = this.getStripe();

    await this.assertPaymentMethodCanBeUsed(options.userId, customerId, paymentMethodId);

    await this.writeCustomerDefault({ id: options.userId, tokenVersion: options.tokenVersion ?? 0 }, customerId, paymentMethodId);

    // Create subscription
    const subscriptionParams: Parameters<StripeClient['subscriptions']['create']>[0] = {
      customer: customerId,
      items: [{price: priceId}],
      payment_behavior: 'default_incomplete',
      default_payment_method: paymentMethodId,
      payment_settings: {
        save_default_payment_method: 'on_subscription',
      },
      ...(options?.metadata && { metadata: options.metadata }),
      expand: SUBSCRIPTION_EXPAND,
    };

    const subscription = options?.idempotencyKey
      ? await stripe.subscriptions.create(subscriptionParams, {
        idempotencyKey: options.idempotencyKey,
      })
      : await stripe.subscriptions.create(subscriptionParams);

    return subscription;
  }

  async retrieveSubscription(subscriptionId: string): Promise<StripeSubscription> {
    const stripe = this.getStripe();

    return await stripe.subscriptions.retrieve(subscriptionId, {
      expand: SUBSCRIPTION_EXPAND,
    });
  }

  /** Match the funded period using subscription lines, excluding proration adjustments. */
  async findCurrentPaidInvoiceId(subscription: StripeSubscription): Promise<string | null> {
    const item = subscription.items.data[0];
    const latest = typeof subscription.latest_invoice === 'object' ? subscription.latest_invoice : null;
    const fundsPeriod = (line: StripeInvoice['lines']['data'][number]) => {
      const details = line.parent?.subscription_item_details;
      return item && details?.subscription_item === item.id && !details.proration
        && line.period.start === item.current_period_start && line.period.end === item.current_period_end;
    };

    if (latest?.status === 'paid' && (!latest.lines || latest.lines.data.some(fundsPeriod))) {
      return latest.id;
    }
    for await (const invoice of this.getStripe().invoices.list({
      subscription: subscription.id, status: 'paid', limit: 100,
    })) {
      if (invoice.lines.data.some(fundsPeriod)) return invoice.id;
      if (invoice.lines?.has_more) {
        // The invoice's embedded lines are only the first page.
        const lines = this.getStripe().invoices.listLineItems(invoice.id, { limit: 100 });
        for await (const line of lines) {
          if (fundsPeriod(line)) return invoice.id;
        }
      }
    }
    return null;
  }

  /** Null when Stripe does not know the subscription. */
  async findSubscription(subscriptionId: string): Promise<StripeSubscription | null> {
    try {
      return await this.retrieveSubscription(subscriptionId);
    } catch (error) {
      if (this.isMissingResourceError(error)) {
        return null;
      }
      throw error;
    }
  }

  async cancelSubscription(subscriptionId: string): Promise<StripeSubscription> {
    const stripe = this.getStripe();
    // Cancel at period end to allow user to continue using until paid period expires
    return await stripe.subscriptions.update(subscriptionId, {
      cancel_at_period_end: true,
    });
  }

  async cancelSubscriptionImmediately(subscriptionId: string): Promise<StripeSubscription | null> {
    const stripe = this.getStripe();
    try {
      return await stripe.subscriptions.cancel(subscriptionId);
    } catch (error) {
      // Already ended is what the caller wanted.
      const current = await stripe.subscriptions.retrieve(subscriptionId).catch(() => null);
      if (current && ['canceled', 'incomplete_expired'].includes(current.status)) {
        return current;
      }
      if (!current && this.isMissingResourceError(error)) {
        return null;
      }
      throw error;
    }
  }

  /** Subscriptions of this customer that can still produce an invoice. */
  async listBillableSubscriptionIds(customerId: string): Promise<string[]> {
    const stripe = this.getStripe();
    const ids: string[] = [];

    try {
      // Without a status filter Stripe leaves out canceled subscriptions only.
      for await (const subscription of stripe.subscriptions.list({customer: customerId, limit: 100})) {
        if (subscription.status !== 'incomplete_expired') {
          ids.push(subscription.id);
        }
      }
    } catch (error) {
      if (!this.isMissingResourceError(error)) {
        throw error;
      }
    }

    return ids;
  }

  /**
   * Moves a running subscription to another price and charges the difference now.
   * If the card is declined or needs confirmation, Stripe rejects the whole
   * change and the old plan stays untouched.
   */
  async changeSubscriptionPrice(
    subscriptionId: string,
    priceId: string,
    paymentMethodId: string,
    options: {userId: string; customerId: string; idempotencyKey?: string; metadata?: Record<string, string>},
  ): Promise<StripeSubscription> {
    const stripe = this.getStripe();
    await this.assertPaymentMethodCanBeUsed(options.userId, options.customerId, paymentMethodId);

    const current = await stripe.subscriptions.retrieve(subscriptionId);
    await stripe.subscriptions.update(subscriptionId, {
      items: [{id: current.items.data[0].id, price: priceId}],
      default_payment_method: paymentMethodId,
      cancel_at_period_end: false,
      payment_behavior: 'error_if_incomplete',
      proration_behavior: 'always_invoice',
      ...(options.metadata && {metadata: options.metadata}),
    }, options.idempotencyKey ? {idempotencyKey: options.idempotencyKey} : undefined);

    return await this.retrieveSubscription(subscriptionId);
  }

  /** Finds the invoice a charge or dispute belongs to. Charges no longer carry it themselves. */
  async findInvoiceIdForPaymentIntent(paymentIntentId: string): Promise<string | null> {
    const stripe = this.getStripe();
    const payments = await stripe.invoicePayments.list({
      payment: {type: 'payment_intent', payment_intent: paymentIntentId},
      limit: 1,
    });
    const invoice = payments.data[0]?.invoice;
    return typeof invoice === 'string' ? invoice : invoice?.id ?? null;
  }

  async cancelPaymentIntent(paymentIntentId: string): Promise<StripePaymentIntent> {
    return await this.getStripe().paymentIntents.cancel(paymentIntentId);
  }

  /** One-time payments of a customer: our purchase ID to Stripe's payment ID. */
  async findPaymentIntentsByPurchase(customerId: string, createdAfter: Date): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    // A minute of margin, because the two clocks can differ.
    const created = {gte: Math.floor(createdAfter.getTime() / 1000) - 60};
    for await (const intent of this.getStripe().paymentIntents.list({customer: customerId, created, limit: 100})) {
      if (intent.metadata?.purchaseId) {
        found.set(intent.metadata.purchaseId, intent.id);
      }
    }
    return found;
  }

  /** Recent objects for the reconciliation job, newest first. */
  listSubscriptionsSince(createdAfter: Date) {
    return this.getStripe().subscriptions.list({
      status: 'all',
      created: {gte: Math.floor(createdAfter.getTime() / 1000)},
      limit: 100,
      expand: SUBSCRIPTION_EXPAND.map((path) => `data.${path}`),
    });
  }

  listPaymentIntentsSince(createdAfter: Date) {
    return this.getStripe().paymentIntents.list({
      created: {gte: Math.floor(createdAfter.getTime() / 1000)},
      limit: 100,
    });
  }

  async reactivateSubscription(subscriptionId: string, paymentMethodId?: string): Promise<StripeSubscription> {
    const stripe = this.getStripe();

    return await stripe.subscriptions.update(subscriptionId, {
      cancel_at_period_end: false,
      // The subscription's own card takes precedence over the customer's default.
      ...(paymentMethodId && {default_payment_method: paymentMethodId}),
    });
  }

  async listInvoices(customerId: string, limit: number = 24): Promise<StripeInvoiceSummary[]> {
    const stripe = this.getStripe();

    try {
      const invoices = await stripe.invoices.list({
        customer: customerId,
        limit,
      });

      return invoices.data.map((invoice) => ({
        id: invoice.id as string,
        number: invoice.number,
        status: invoice.status,
        currency: invoice.currency.toUpperCase(),
        totalCents: invoice.total,
        amountPaidCents: invoice.amount_paid,
        createdAt: new Date(invoice.created * 1000).toISOString(),
        hostedInvoiceUrl: invoice.hosted_invoice_url ?? null,
        invoicePdfUrl: invoice.invoice_pdf ?? null,
      }));
    } catch (error) {
      if (this.isMissingResourceError(error)) {
        return [];
      }

      throw error;
    }
  }

  async constructWebhookEvent(
    payload: string | Buffer,
    signature: string,
    webhookSecret: string
  ): Promise<StripeEvent> {
    const stripe = this.getStripe();
    return stripe.webhooks.constructEvent(payload, signature, webhookSecret);
  }

  async createPaymentIntent(
    customerId: string,
    amountCents: number,
    currency: string = 'USD',
    description?: string,
    paymentMethodId?: string,
    options?: CreatePaymentIntentOptions,
  ): Promise<StripePaymentIntent> {
    const stripe = this.getStripe();

    const paymentIntentParams: StripePaymentIntentCreateParams = {
      customer: customerId,
      amount: amountCents,
      currency: currency.toLowerCase(),
      description,
      payment_method_types: ['card'],
      confirmation_method: 'automatic',
      ...(options?.metadata && { metadata: options.metadata }),
      ...(paymentMethodId && {
        payment_method: paymentMethodId,
        confirm: true,
        use_stripe_sdk: true,
      }),
    };

    if (options?.idempotencyKey) {
      return await stripe.paymentIntents.create(paymentIntentParams, {
        idempotencyKey: options.idempotencyKey,
      });
    }

    return await stripe.paymentIntents.create(paymentIntentParams);
  }

  async retrievePaymentIntent(paymentIntentId: string): Promise<StripePaymentIntent> {
    const stripe = this.getStripe();
    return await stripe.paymentIntents.retrieve(paymentIntentId);
  }

  isMissingResource(error: unknown): boolean {
    return this.isMissingResourceError(error);
  }

}
