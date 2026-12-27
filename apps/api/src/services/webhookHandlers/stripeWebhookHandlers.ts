import { logger } from '../../lib/logger';
import Stripe from 'stripe';
import prisma from '../../lib/database';
import { IapProductService } from '../iapProductService';
import { StripeReversalService } from '../stripeReversalService';
import { getPaidInvoiceAmount, type StripeInvoiceLike } from '../subscription/stripeSubscriptionState';
import {
  recordInvoiceCharge,
  StripeSubscriptionSync,
  type LocalSubscription,
} from '../subscription/stripeSubscriptionSync';
import {
  buildAnalyticsInsertId,
  trackPurchaseCompleted,
} from '../userAnalyticsService';
import { WebhookEventIdempotencyService } from '../webhookEventIdempotencyService';

type StripeClient = InstanceType<typeof Stripe>;
type StripeEvent = ReturnType<StripeClient['webhooks']['constructEvent']>;
type StripePaymentIntent = Awaited<ReturnType<StripeClient['paymentIntents']['retrieve']>>;
type StripePaymentMethod = Awaited<ReturnType<StripeClient['paymentMethods']['retrieve']>>;
type EventHandler = (event: StripeEvent) => Promise<void>;

/**
 * Handlers either finish or throw. A thrown error marks the event as failed and
 * answers with an error status, so Stripe delivers it again.
 */
export class StripeWebhookHandler {
  private readonly idempotency = new WebhookEventIdempotencyService();
  private subscriptionSync: StripeSubscriptionSync | null = null;

  private readonly handlers: Record<string, EventHandler> = {
    'checkout.session.completed': (event) => this.handleCheckoutSessionCompleted(event),

    'invoice.paid': (event) => this.handleInvoice(event, 'SUCCEEDED'),
    'invoice.payment_failed': (event) => this.handleInvoice(event, 'FAILED'),

    'customer.subscription.created': (event) => this.handleSubscriptionChanged(event),
    'customer.subscription.updated': (event) => this.handleSubscriptionChanged(event),
    'customer.subscription.paused': (event) => this.handleSubscriptionChanged(event),
    'customer.subscription.resumed': (event) => this.handleSubscriptionChanged(event),
    'customer.subscription.deleted': (event) => this.handleSubscriptionDeleted(event),

    'payment_intent.succeeded': (event) => this.handlePaymentIntentSucceeded(event),
    'payment_intent.payment_failed': (event) => this.handlePaymentIntentFailed(event),
    'payment_intent.canceled': (event) => this.handlePaymentIntentFailed(event),

    'charge.refunded': (event) => this.handleChargeRefunded(event),
    'charge.dispute.created': (event) => this.handleDisputeCreated(event),
    'charge.dispute.closed': (event) => this.handleDisputeClosed(event),

    'payment_method.detached': (event) => this.handlePaymentMethodDetached(event),
  };

  async handleEvent(event: StripeEvent): Promise<boolean> {
    try {
      return await this.idempotency.processOnce(
        {
          provider: 'STRIPE',
          eventId: event.id,
          eventType: event.type,
        },
        () => this.dispatchEvent(event),
      );
    } catch (error) {
      logger.error(`Error handling Stripe webhook ${event.type}:`, error);
      return false;
    }
  }

  private async dispatchEvent(event: StripeEvent): Promise<boolean> {
    const handler = this.handlers[event.type];
    if (!handler) {
      logger.info(`Unhandled Stripe event type: ${event.type}`);
      return true;
    }

    await handler(event);
    return true;
  }

  private getSync(): StripeSubscriptionSync {
    this.subscriptionSync ??= new StripeSubscriptionSync();
    return this.subscriptionSync;
  }

  private getId(value: unknown): string | null {
    if (typeof value === 'string') {
      return value.trim() || null;
    }
    const id = (value as { id?: unknown } | null | undefined)?.id;
    return typeof id === 'string' ? id : null;
  }

  private getInvoiceSubscriptionId(invoice: any): string | null {
    return this.getId(invoice.parent?.subscription_details?.subscription)
      // Endpoints created with an older API version still send this one.
      ?? this.getId(invoice.subscription);
  }

  private async handleCheckoutSessionCompleted(event: StripeEvent): Promise<void> {
    const session = event.data.object as { mode?: string; subscription?: unknown };
    const subscriptionId = session.mode === 'subscription' ? this.getId(session.subscription) : null;
    if (subscriptionId) {
      await this.getSync().syncById(subscriptionId);
    }
  }

  private async handleSubscriptionChanged(event: StripeEvent): Promise<void> {
    const { id } = event.data.object as { id: string };
    const { local, remote } = await this.getSync().syncById(id);
    if (!local && remote.status !== 'canceled') {
      await this.assertNotOurs(id);
    }
  }

  private async handleSubscriptionDeleted(event: StripeEvent): Promise<void> {
    // The end of a subscription is final, so the event itself is enough.
    const subscription = event.data.object as any;
    await this.getSync().store({ ...subscription, status: 'canceled' });
  }

  private async handleInvoice(event: StripeEvent, status: 'SUCCEEDED' | 'FAILED'): Promise<void> {
    const invoice = event.data.object as StripeInvoiceLike;
    const subscriptionId = this.getInvoiceSubscriptionId(invoice);
    if (!subscriptionId) {
      return;
    }

    const { local, remote } = await this.getSync().syncById(subscriptionId);
    if (!local) {
      await this.assertNotOurs(subscriptionId);
      return;
    }

    // The event usually has no payment list; the subscription's own latest invoice does.
    const latest = remote.latest_invoice;
    const payments = invoice.payments ?? (latest?.id === invoice.id ? latest.payments : undefined);
    await recordInvoiceCharge(local, { ...invoice, payments }, status);

    if (status === 'SUCCEEDED') {
      await this.trackInvoicePaid(local, invoice);
    }
  }

  /**
   * An unknown subscription may belong to another product on the same Stripe
   * account. One created by this app always names its user, so failing here
   * keeps it in Stripe's retry queue and visible in the dashboard.
   */
  private async assertNotOurs(stripeSubscriptionId: string): Promise<void> {
    const request = await prisma.stripeSubscriptionRequest.findFirst({ where: { stripeSubscriptionId } });
    if (!request) {
      return;
    }
    const user = await prisma.user.findUnique({ where: { id: request.userId }, select: { isDeleted: true } });
    if (user && !user.isDeleted) {
      throw new Error(`Stripe subscription ${stripeSubscriptionId} was paid for but could not be stored`);
    }
  }

  private async trackInvoicePaid(subscription: LocalSubscription, invoice: StripeInvoiceLike): Promise<void> {
    const paid = getPaidInvoiceAmount(invoice);
    if (!paid) return;
    await trackPurchaseCompleted({
      user: { id: subscription.userId, attribution: subscription.attribution },
      attribution: subscription.attribution,
      insertId: buildAnalyticsInsertId('purchase', 'subscription', 'stripe', invoice.id ?? subscription.id),
      purchaseKind: 'subscription',
      provider: 'stripe',
      productId: subscription.planId,
      providerProductId: subscription.plan.stripePriceId,
      productName: subscription.plan.name,
      priceCents: paid.amountCents,
      currency: paid.currency,
      duration: subscription.plan.interval.toLowerCase(),
      planId: subscription.planId,
      subscriptionId: subscription.id,
    });
  }

  private async handlePaymentIntentSucceeded(event: StripeEvent): Promise<void> {
    const paymentIntent = event.data.object as StripePaymentIntent;

    // Never over REFUNDED: this event may arrive after the refund.
    await prisma.transaction.updateMany({
      where: {
        provider: 'STRIPE',
        type: 'CHARGE',
        stripePaymentIntentId: paymentIntent.id,
        status: { in: ['PENDING', 'FAILED'] },
      },
      data: {
        status: 'SUCCEEDED',
        amountVerified: Number.isSafeInteger(paymentIntent.amount_received) && /^[a-z]{3}$/i.test(paymentIntent.currency),
        ...(Number.isSafeInteger(paymentIntent.amount_received) && { amountCents: paymentIntent.amount_received }),
        ...(paymentIntent.currency && { currency: paymentIntent.currency.toUpperCase() }),
      },
    });
    await new IapProductService().fulfillStripePurchase(paymentIntent.id, paymentIntent.metadata?.purchaseId);
  }

  private async handlePaymentIntentFailed(event: StripeEvent): Promise<void> {
    const paymentIntent = event.data.object as StripePaymentIntent;
    const purchaseId = paymentIntent.metadata?.purchaseId;

    await prisma.transaction.updateMany({
      where: { provider: 'STRIPE', type: 'CHARGE', stripePaymentIntentId: paymentIntent.id, status: 'PENDING' },
      data: { status: 'FAILED' },
    });
    await prisma.oneTimePurchase.updateMany({
      where: {
        provider: 'STRIPE',
        status: 'PENDING',
        OR: [
          { stripePaymentIntentId: paymentIntent.id },
          ...(purchaseId ? [{ id: purchaseId, stripePaymentIntentId: null }] : []),
        ],
      },
      data: { status: 'FAILED', stripePaymentIntentId: paymentIntent.id },
    });
  }

  private async handleChargeRefunded(event: StripeEvent): Promise<void> {
    const charge = event.data.object as any;
    const paymentIntentId = this.getId(charge.payment_intent);
    if (paymentIntentId) {
      await new StripeReversalService().apply({
        paymentIntentId,
        purchaseId: charge.metadata?.purchaseId,
        amountCents: Number.isSafeInteger(charge.amount_refunded) ? charge.amount_refunded : NaN,
        currency: charge.currency,
      });
    }
  }

  /** Access stays while a dispute is open: many are withdrawn or won. */
  private async handleDisputeCreated(event: StripeEvent): Promise<void> {
    const dispute = event.data.object as any;
    logger.warn('Stripe dispute opened', {
      disputeId: dispute.id,
      paymentIntentId: this.getId(dispute.payment_intent),
      reason: dispute.reason,
    });
  }

  private async handleDisputeClosed(event: StripeEvent): Promise<void> {
    const dispute = event.data.object as any;
    const paymentIntentId = this.getId(dispute.payment_intent);
    if (dispute.status === 'lost' && paymentIntentId) {
      await new StripeReversalService().apply({
        paymentIntentId,
        purchaseId: dispute.metadata?.purchaseId,
        disputeId: dispute.id,
        amountCents: Number.isSafeInteger(dispute.amount) ? dispute.amount : null,
        currency: dispute.currency,
      });
    }
  }

  private async handlePaymentMethodDetached(event: StripeEvent): Promise<void> {
    const paymentMethod = event.data.object as StripePaymentMethod;
    const previous = event.data.previous_attributes as { customer?: unknown } | undefined;
    const stripeCustomerId = this.getId(paymentMethod.customer) ?? this.getId(previous?.customer);
    if (stripeCustomerId) {
      await prisma.paymentMethod.deleteMany({
        where: { stripePaymentMethodId: paymentMethod.id, user: { stripeCustomerId } },
      });
    }
  }
}
