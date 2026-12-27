import { type ProductOffer, snapshotProductOffer, storeMoney, validateOfferRevision } from './offers';
import { resolvePurchaseEffect } from './purchaseEffects';
import { Prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { randomUUID } from 'crypto';
import { User, Product, OneTimePurchase, StripeOneTimePurchaseRequest } from '../lib/prisma';
import prisma from '../lib/database';
import { BadRequestError, ConflictError, NotFoundError } from '../lib/errors';
import { STRIPE_REQUEST_REPLAY_MS, StripeService } from './stripeService';
import { type GoogleOrderEvidence, IapSubscriptionService } from './iapSubscriptionService';
import { accountAttribution } from './consentService';
import { lockAccount, requireCurrentSession } from './currentAccount';
import {
  buildAnalyticsInsertId,
  trackPurchaseCompleted,
} from './userAnalyticsService';
import { isUniqueConstraintError } from './webhookEventIdempotencyService';
import type { AcceptedNativeProduct } from './nativeCheckout';

type OneTimePurchaseWithProduct = OneTimePurchase & { product: Product | null };

export { PREMIUM_PACK_IDS } from './purchaseEffects';

const REQUEST_PROCESSING_STALE_MS = 15 * 60 * 1000;

type ClaimedStripeOneTimePurchaseRequest = {
  request: StripeOneTimePurchaseRequest;
  shouldCreate: boolean;
};

type StripeOneTimePurchaseCreateContext = {
  requestId: string;
  requestRecordId: string;
  purchaseId?: string | null;
  stripePaymentIntentId?: string | null;
  amountCents: number;
  currency: string;
  productName: string;
  acceptedOffer?: ProductOffer;
};

type PurchaseAnalyticsUser = {
  id: string;
  email?: string | null;
  phoneNumber?: string | null;
  name?: string | null;
  attribution?: unknown;
};

function normalizeRequestError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 1000);
}

export class IapProductService {
  private stripeService: StripeService;
  private iapSubscriptionService: IapSubscriptionService | null = null;

  constructor() {
    this.stripeService = new StripeService();
  }

  private getIapSubscriptionService(): IapSubscriptionService {
    if (!this.iapSubscriptionService) {
      this.iapSubscriptionService = new IapSubscriptionService();
    }

    return this.iapSubscriptionService;
  }

  private toStripeOneTimePurchaseCreateContext(
    request: StripeOneTimePurchaseRequest,
  ): StripeOneTimePurchaseCreateContext {
    return {
      requestId: request.requestId,
      requestRecordId: request.id,
      purchaseId: request.purchaseId,
      stripePaymentIntentId: request.stripePaymentIntentId,
      amountCents: request.amountCents,
      currency: request.currency,
      productName: request.productName,
      acceptedOffer: request.acceptedOffer as ProductOffer | undefined,
    };
  }

  private async claimStripeOneTimePurchaseRequest(
    userId: string,
    product: Product,
    paymentMethodId: string,
    requestId: string,
    selection?: { revision?: number; stripeProductId: string },
  ): Promise<ClaimedStripeOneTimePurchaseRequest> {
    const staleCutoff = new Date(Date.now() - REQUEST_PROCESSING_STALE_MS);

    await prisma.stripeOneTimePurchaseRequest.updateMany({
      where: {
        userId,
        productId: product.id,
        status: 'PROCESSING',
        updatedAt: { lt: staleCutoff },
      },
      data: {
        status: 'FAILED',
        errorMessage: 'Stripe one-time purchase request timed out',
      },
    });

    const resume = async () => {
      const existing = await prisma.stripeOneTimePurchaseRequest.findUnique({
        where: { userId_requestId: { userId, requestId } },
      });
      return existing && this.claimExistingStripeOneTimePurchaseRequest(existing, product, paymentMethodId);
    };
    if (selection) {
      // Accepted attempts are independent of the current catalog and may outlive retirement.
      const existing = await resume();
      if (existing) return existing;
      validateOfferRevision(product.offerRevision, selection.revision);
      if (product.stripeProductId !== selection.stripeProductId) {
        throw new BadRequestError('Invalid Stripe product ID for this product');
      }
    }
    const acceptedOffer = snapshotProductOffer(product);
    try {
      const request = await prisma.stripeOneTimePurchaseRequest.create({
        data: {
          userId,
          requestId,
          productId: product.id,
          paymentMethodId,
          amountCents: product.priceCents,
          currency: product.currency,
          productName: product.name,
          acceptedOffer,
          status: 'PROCESSING',
        },
      });

      return { request, shouldCreate: true };
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }
    }

    const existing = await resume();
    if (existing) return existing;
    throw new ConflictError('Stripe purchase request could not be loaded', 'REQUEST_IN_PROGRESS');
  }

  private async claimExistingStripeOneTimePurchaseRequest(
    existingRequest: StripeOneTimePurchaseRequest,
    product: Product,
    paymentMethodId: string,
  ): Promise<ClaimedStripeOneTimePurchaseRequest> {
    if (
      existingRequest.productId !== product.id
      || existingRequest.paymentMethodId !== paymentMethodId
    ) {
      throw new ConflictError('Request ID was already used for different purchase parameters', 'REQUEST_ENDED');
    }

    if (existingRequest.status === 'PROCESSED') {
      return { request: existingRequest, shouldCreate: false };
    }

    if (existingRequest.purchaseId && existingRequest.stripePaymentIntentId) {
      return { request: existingRequest, shouldCreate: false };
    }

    if (existingRequest.status === 'PROCESSING') {
      throw new ConflictError('Stripe purchase request is already processing', 'REQUEST_IN_PROGRESS');
    }

    const updateResult = await prisma.stripeOneTimePurchaseRequest.updateMany({
      where: {
        id: existingRequest.id,
        status: existingRequest.status,
      },
      data: {
        status: 'PROCESSING',
        errorMessage: null,
        processedAt: null,
      },
    });

    if (updateResult.count !== 1) {
      throw new ConflictError('Stripe purchase request is already processing', 'REQUEST_IN_PROGRESS');
    }

    return {
      request: {
        ...existingRequest,
        status: 'PROCESSING',
        errorMessage: null,
        processedAt: null,
      },
      shouldCreate: true,
    };
  }

  private async markStripeOneTimePurchaseRequestHasStripeId(
    requestRecordId: string,
    stripePaymentIntentId: string,
  ): Promise<void> {
    await prisma.stripeOneTimePurchaseRequest.update({
      where: { id: requestRecordId },
      data: { stripePaymentIntentId },
    });
  }

  private async markStripeOneTimePurchaseRequestProcessed(
    requestRecordId: string,
    purchase: OneTimePurchase,
    paymentIntent: { id: string },
  ): Promise<void> {
    await prisma.stripeOneTimePurchaseRequest.update({
      where: { id: requestRecordId },
      data: {
        status: 'PROCESSED',
        purchaseId: purchase.id,
        stripePaymentIntentId: paymentIntent.id,
        errorMessage: null,
        processedAt: new Date(),
      },
    });
  }

  private async markStripeOneTimePurchaseRequestFailed(
    requestRecordId: string,
    error: unknown,
  ): Promise<void> {
    await prisma.stripeOneTimePurchaseRequest.update({
      where: { id: requestRecordId },
      data: {
        status: 'FAILED',
        errorMessage: normalizeRequestError(error),
      },
    });
  }

  private async trackStripeOneTimePurchaseCompleted(
    user: PurchaseAnalyticsUser,
    purchase: OneTimePurchase,
    product: Product,
    paymentIntentId: string,
  ): Promise<void> {
    const offer = purchase.acceptedOffer as ProductOffer | null;
    await trackPurchaseCompleted({
      user: {
        id: user.id,
        attribution: user.attribution,
      },
      attribution: purchase.attribution ?? user.attribution,
      insertId: buildAnalyticsInsertId(
        'purchase',
        'one_time',
        'stripe',
        paymentIntentId,
      ),
      purchaseKind: 'one_time',
      provider: 'stripe',
      productId: product.id,
      providerProductId: offer?.stripeProductId ?? product.stripeProductId,
      productName: offer?.name ?? product.name,
      priceCents: purchase.amountCents,
      currency: purchase.currency,
      isConsumable: offer?.isConsumable ?? product.isConsumable,
      value: offer?.effect.grantedCredits ?? product.value,
    });
  }

  async createStripePurchase(
    user: User,
    product: Product,
    paymentMethodId: string,
    requestId: string,
    selection?: { revision?: number; stripeProductId: string },
  ): Promise<{ purchase: OneTimePurchase; paymentIntent: any }> {
    const claimedRequest = await this.claimStripeOneTimePurchaseRequest(
      user.id,
      product,
      paymentMethodId,
      requestId,
      selection,
    );

    if (!claimedRequest.shouldCreate) {
      return await this.buildResultFromExistingStripeOneTimePurchaseRequest(
        user,
        claimedRequest.request,
      );
    }

    const context = this.toStripeOneTimePurchaseCreateContext(claimedRequest.request);
    const acceptedProduct = context.acceptedOffer
      ? { ...product, ...context.acceptedOffer } : product;
    try {
      if (claimedRequest.request.acceptedOffer === null && !context.stripePaymentIntentId) {
        throw new ConflictError('Original purchase terms require reconciliation', 'REQUEST_IN_PROGRESS');
      }
      const result = await this.createStripePurchaseCore(
        user,
        acceptedProduct,
        paymentMethodId,
        context,
      );

      await this.markStripeOneTimePurchaseRequestProcessed(
        claimedRequest.request.id,
        result.purchase,
        result.paymentIntent,
      );

      return result;
    } catch (error) {
      if (!(error instanceof ConflictError) || !product.isConsumable) {
        await this.markStripeOneTimePurchaseRequestFailed(
          claimedRequest.request.id,
          error,
        ).catch((updateError) => {
          logger.error('Failed to mark Stripe purchase request as failed:', updateError);
        });
      }

      throw error;
    }
  }

  private async buildResultFromExistingStripeOneTimePurchaseRequest(
    user: User,
    request: StripeOneTimePurchaseRequest,
  ): Promise<{ purchase: OneTimePurchase; paymentIntent: any }> {
    const purchase = request.purchaseId
      ? await prisma.oneTimePurchase.findFirst({
        where: {
          id: request.purchaseId,
          userId: user.id,
          provider: 'STRIPE',
        },
        include: { product: true },
      })
      : request.stripePaymentIntentId
        ? await prisma.oneTimePurchase.findFirst({
          where: {
            userId: user.id,
            provider: 'STRIPE',
            stripePaymentIntentId: request.stripePaymentIntentId,
          },
          include: { product: true },
        })
        : null;

    if (!purchase) {
      throw new ConflictError('Stripe purchase request is still being finalized', 'REQUEST_IN_PROGRESS');
    }

    const paymentIntentId = request.stripePaymentIntentId ?? purchase.stripePaymentIntentId;
    if (!paymentIntentId) {
      throw new ConflictError('Stripe purchase request is still being finalized', 'REQUEST_IN_PROGRESS');
    }

    const paymentIntent = await this.stripeService.retrievePaymentIntent(paymentIntentId);
    const purchaseProduct = purchase.product;
    let resultPurchase: OneTimePurchase = purchase;

    if (resultPurchase.stripePaymentIntentId !== paymentIntent.id) {
      resultPurchase = await prisma.oneTimePurchase.update({
        where: { id: resultPurchase.id },
        data: { stripePaymentIntentId: paymentIntent.id },
      });
    }

    if (paymentIntent.status === 'succeeded' && resultPurchase.status !== 'SUCCEEDED') {
      if (!purchaseProduct) {
        throw new Error('Purchase product not found');
      }

      const completion = await this.markStripePurchaseSucceeded(
        resultPurchase,
        purchaseProduct,
        paymentIntent.id,
      );

      if (completion.fulfilled) {
        await this.trackStripeOneTimePurchaseCompleted(
          user,
          completion.purchase,
          purchaseProduct,
          paymentIntent.id,
        );
      }

      return { purchase: completion.purchase, paymentIntent };
    }

    return { purchase: resultPurchase, paymentIntent };
  }

  private async createStripePurchaseCore(
    user: User,
    product: Product,
    paymentMethodId: string,
    createContext: StripeOneTimePurchaseCreateContext,
  ): Promise<{ purchase: OneTimePurchase; paymentIntent: any }> {
    let purchase = createContext.purchaseId
      ? await prisma.oneTimePurchase.findFirst({
        where: {
          id: createContext.purchaseId,
          userId: user.id,
          provider: 'STRIPE',
        },
      })
      : null;

    if (!purchase && !product.isConsumable) {
      await this.closeUnfinishedPurchases(user, product.id);
    }

    if (!purchase) {
      purchase = await prisma.$transaction(async (tx) => {
        const owner = requireCurrentSession(await lockAccount(tx, user.id), user.tokenVersion);
        if (!product.isConsumable) {
          await this.assertNotOwned(tx, user.id, product);
        }

        const purchaseId = randomUUID();
        const reservedRequest = await tx.stripeOneTimePurchaseRequest.updateMany({
          where: {
            id: createContext.requestRecordId,
            purchaseId: null,
          },
          data: { purchaseId },
        });

        if (reservedRequest.count !== 1) {
          const currentRequest = await tx.stripeOneTimePurchaseRequest.findUnique({
            where: { id: createContext.requestRecordId },
            select: { purchaseId: true },
          });

          if (!currentRequest?.purchaseId) {
            throw new ConflictError('Stripe purchase request is already processing', 'REQUEST_IN_PROGRESS');
          }

          const existingPurchase = await tx.oneTimePurchase.findFirst({
            where: {
              id: currentRequest.purchaseId,
              userId: user.id,
              provider: 'STRIPE',
            },
          });

          if (existingPurchase) {
            return existingPurchase;
          }

          throw new ConflictError('Stripe purchase request is still being finalized', 'REQUEST_IN_PROGRESS');
        }

        const createdPurchase = await tx.oneTimePurchase.create({
          data: {
            id: purchaseId,
            userId: user.id,
            productId: product.id,
            amountCents: createContext.amountCents,
            currency: createContext.currency,
            acceptedOffer: createContext.acceptedOffer,
            status: 'PENDING',
            provider: 'STRIPE',
            attribution: accountAttribution(owner),
          },
        });

        return createdPurchase;
      });
    } else if (purchase.status === 'FAILED' && !purchase.stripePaymentIntentId) {
      const failedPurchase = purchase;
      purchase = await prisma.$transaction(async (tx) => {
        // It may have been bought with another request in the meantime.
        if (!product.isConsumable) {
          await this.assertNotOwned(tx, user.id, product);
        }
        await tx.oneTimePurchase.updateMany({
          where: { id: failedPurchase.id, status: 'FAILED' },
          data: { status: 'PENDING' },
        });
        return await tx.oneTimePurchase.findUniqueOrThrow({ where: { id: failedPurchase.id } });
      });
    }

    let paymentIntent: any;

    try {
      const knownIntentId = createContext.stripePaymentIntentId ?? purchase.stripePaymentIntentId;
      if (knownIntentId) {
        paymentIntent = await this.stripeService.retrievePaymentIntent(
          knownIntentId,
        );
      } else {
        if (Date.now() - purchase.createdAt.getTime() >= STRIPE_REQUEST_REPLAY_MS) {
          throw new ConflictError('This payment needs reconciliation before it can continue.', 'REQUEST_IN_PROGRESS');
        }
        const customerId = await this.stripeService.getOrCreateCustomer(
          user,
          `stripe_customer:${user.id}`,
        );

        paymentIntent = await this.stripeService.createPaymentIntent(
          customerId,
          createContext.amountCents,
          createContext.currency,
          `Purchase: ${createContext.productName}`,
          paymentMethodId,
          {
            idempotencyKey: `stripe_one_time_purchase_request:${createContext.requestRecordId}`,
            metadata: {
              purchaseId: purchase.id,
              userId: user.id,
              productId: product.id,
              requestId: createContext.requestId,
              requestRecordId: createContext.requestRecordId,
              purchaseKind: 'one_time',
            },
          },
        );

        await this.markStripeOneTimePurchaseRequestHasStripeId(
          createContext.requestRecordId,
          paymentIntent.id,
        );
      }
    } catch (error) {
      await this.failPendingPurchase(purchase.id).catch((updateError) => {
        logger.error(`Failed to mark Stripe purchase ${purchase.id} as failed:`, updateError);
      });

      throw error;
    }

    let resultPurchase = purchase;
    if (resultPurchase.stripePaymentIntentId !== paymentIntent.id) {
      resultPurchase = await prisma.oneTimePurchase.update({
        where: { id: resultPurchase.id },
        data: { stripePaymentIntentId: paymentIntent.id },
      });
    }

    if (paymentIntent.status === 'succeeded' && resultPurchase.status !== 'SUCCEEDED') {
      const completion = await this.markStripePurchaseSucceeded(resultPurchase, product);
      resultPurchase = completion.purchase;

      if (!completion.fulfilled) {
        return { purchase: resultPurchase, paymentIntent };
      }

      await this.trackStripeOneTimePurchaseCompleted(
        user,
        resultPurchase,
        product,
        paymentIntent.id,
      );
    }

    return { purchase: resultPurchase, paymentIntent };
  }

  /** The row lock makes parallel purchases of the same user wait for each other. */
  private async assertNotOwned(tx: any, userId: string, product: Product): Promise<void> {
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const existing = await tx.oneTimePurchase.findFirst({
      where: { userId, productId: product.id, status: { in: ['SUCCEEDED', 'PENDING'] }, paymentAccessRevoked: false },
    });
    if (existing) {
      throw new ConflictError(
        existing.status === 'SUCCEEDED'
          ? `You already own ${product.name}`
          : `A payment for ${product.name} is still being processed`,
        existing.status === 'PENDING' ? 'REQUEST_IN_PROGRESS' : undefined,
      );
    }
  }

  /**
   * Settles earlier attempts for the same product before a new one may be charged.
   * A payment that is still open at Stripe is cancelled, so it cannot be paid later
   * as well. That includes FAILED ones: Stripe keeps a declined payment open.
   */
  private async closeUnfinishedPurchases(user: User, productId: string): Promise<void> {
    const unfinished = await prisma.oneTimePurchase.findMany({
      where: { userId: user.id, productId, provider: 'STRIPE', status: { in: ['PENDING', 'FAILED'] } },
    });
    // The answer from Stripe can get lost after it created the payment. The payment
    // carries our purchase ID, so it can still be found.
    const unknown = unfinished.filter((purchase) => !purchase.stripePaymentIntentId);
    const found = unknown.length > 0 && user.stripeCustomerId
      ? await this.stripeService.findPaymentIntentsByPurchase(
        user.stripeCustomerId,
        new Date(Math.min(...unknown.map((purchase) => purchase.createdAt.getTime()))),
      )
      : new Map<string, string>();

    for (const purchase of unfinished) {
      const paymentIntentId = purchase.stripePaymentIntentId ?? found.get(purchase.id);
      if (!paymentIntentId) {
        // Recent ones may still be on their way to Stripe.
        if (purchase.updatedAt.getTime() < Date.now() - REQUEST_PROCESSING_STALE_MS) {
          await this.failPendingPurchase(purchase.id);
        }
        continue;
      }

      const paymentIntent = await this.stripeService.retrievePaymentIntent(paymentIntentId);
      if (paymentIntent.status === 'succeeded') {
        await this.fulfillStripePurchase(paymentIntentId, purchase.id);
      } else if (paymentIntent.status === 'processing') {
        // Blocks the new attempt until the bank has decided.
        await prisma.oneTimePurchase.updateMany({
          where: { id: purchase.id, status: 'FAILED' },
          data: { status: 'PENDING' },
        });
      } else {
        if (paymentIntent.status !== 'canceled') {
          await this.stripeService.cancelPaymentIntent(paymentIntentId);
        }
        await this.failPendingPurchase(purchase.id);
      }
    }
  }

  /** Never touches a purchase that a webhook has already completed. */
  private async failPendingPurchase(purchaseId: string): Promise<void> {
    await prisma.oneTimePurchase.updateMany({
      where: { id: purchaseId, status: 'PENDING' },
      data: { status: 'FAILED' },
    });
  }

  private async markStripePurchaseSucceeded(
    purchase: OneTimePurchase,
    product: Product,
    paymentIntentId?: string,
  ): Promise<{ purchase: OneTimePurchase; fulfilled: boolean }> {
    return await prisma.$transaction(async (tx) => {
      const owner = await lockAccount(tx, purchase.userId);
      const updated = await tx.oneTimePurchase.updateMany({
        where: {
          id: purchase.id,
          ...(purchase.status === 'SUCCEEDED'
            ? { status: 'SUCCEEDED', awaitingFulfillment: true, acceptedOffer: { not: Prisma.DbNull } }
            : { status: { in: ['PENDING', 'FAILED'] } }),
        },
        data: {
          status: 'SUCCEEDED',
          ...(paymentIntentId ? { stripePaymentIntentId: paymentIntentId } : {}),
        },
      });

      const current = await tx.oneTimePurchase.findUniqueOrThrow({ where: { id: purchase.id } });
      if (!updated.count) return { purchase: current, fulfilled: false };
      if (current.paymentAccessRevoked) return { purchase: current, fulfilled: false };
      if (current.acceptedOffer === null && !(current.awaitingFulfillment && current.grantedCredits !== null)) {
        const current = await tx.oneTimePurchase.update({
          where: { id: purchase.id }, data: { awaitingFulfillment: true },
        });
        return { purchase: current, fulfilled: false };
      }
      const fulfilled = await this.fulfillPurchase(tx, current, product, owner?.isDeleted);
      return { purchase: fulfilled, fulfilled: true };
    });
  }

  private async findStripePurchaseForPaymentIntent(
    paymentIntentId: string,
    purchaseId?: string | null,
  ): Promise<OneTimePurchaseWithProduct | null> {
    const purchase = await prisma.oneTimePurchase.findFirst({
      where: { stripePaymentIntentId: paymentIntentId },
      include: { product: true },
    });

    if (purchase || !purchaseId) {
      return purchase;
    }

    return await prisma.oneTimePurchase.findFirst({
      where: {
        id: purchaseId,
        provider: 'STRIPE',
        stripePaymentIntentId: null,
      },
      include: { product: true },
    });
  }

  private logExistingIapPurchase(
    providerLabel: 'Apple' | 'Google',
    purchaseReference: string,
    userId: string,
    existingPurchase: OneTimePurchase | null,
  ): void {
    if (!existingPurchase) {
      throw new Error(
        `${providerLabel} purchase ${purchaseReference} already exists but could not be loaded`,
      );
    }

    if (existingPurchase && existingPurchase.userId !== userId) {
      throw new Error(
        `${providerLabel} purchase ${purchaseReference} already linked to another user (${existingPurchase.userId})`,
      );
    }

    logger.info(`${providerLabel} purchase already processed: ${purchaseReference}`);
  }

  async processAppleOneTimePurchase(
    user: User,
    productId: string,
    transactionId: string,
    evidence?: GoogleOrderEvidence,
    restoredAt?: Date,
    acceptedOffer?: AcceptedNativeProduct,
  ): Promise<void> {
    // Find the product
    const product = await prisma.product.findUnique({
      where: acceptedOffer ? { id: acceptedOffer.catalogId } : { appleProductId: productId },
    });

    if (!product) {
      throw new Error(`No product found for Apple product ID: ${productId}`);
    }

    let purchase: OneTimePurchase;
    try {
      purchase = await prisma.$transaction(async (tx) => {
        const owner = await lockAccount(tx, user.id);
        // Create purchase record
        const purchase = await tx.oneTimePurchase.create({
          data: {
            userId: user.id,
            productId: product.id,
            ...storeMoney(evidence, acceptedOffer?.currency ?? product.currency),
            acceptedOffer: acceptedOffer ?? snapshotProductOffer(product),
            status: 'SUCCEEDED',
            provider: 'APPLE',
            appleTransactionId: transactionId,
            ...(restoredAt && { lastStoreReversalAt: restoredAt }),
            attribution: accountAttribution(owner),
          },
        });

        // Fulfill the purchase
        await this.fulfillPurchase(tx, purchase, product, owner?.isDeleted);
        return purchase;
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }

      const existingPurchase = await prisma.oneTimePurchase.findFirst({
        where: {
          provider: 'APPLE',
          appleTransactionId: transactionId,
        },
      });
      this.logExistingIapPurchase('Apple', transactionId, user.id, existingPurchase);
      if (existingPurchase) await this.enrichStorePurchase(existingPurchase, product, 'apple_iap', transactionId, evidence);
      return;
    }

    await this.trackStorePurchase(purchase, product, 'apple_iap', transactionId);
    logger.info(`Processed Apple purchase: ${productId} for user ${user.id}`);
  }

  async processGoogleOneTimePurchase(
    user: User,
    productId: string,
    purchaseToken: string,
    orderId: string,
    packageName?: string,
    evidence?: GoogleOrderEvidence,
    acceptedOffer?: AcceptedNativeProduct,
  ): Promise<void> {
    const normalizedOrderId = orderId?.trim() || undefined;

    // Find the product
    const product = await prisma.product.findUnique({
      where: acceptedOffer ? { id: acceptedOffer.catalogId } : { googleProductId: productId },
    });

    if (!product) {
      throw new Error(`No product found for Google product ID: ${productId}`);
    }

    const purchaseReference = normalizedOrderId || purchaseToken;

    let purchase: OneTimePurchase;
    try {
      purchase = await prisma.$transaction(async (tx) => {
        const owner = await lockAccount(tx, user.id);
        // Create purchase record
        const purchase = await tx.oneTimePurchase.create({
          data: {
            userId: user.id,
            productId: product.id,
            ...storeMoney(evidence, acceptedOffer?.currency ?? product.currency),
            acceptedOffer: acceptedOffer ?? snapshotProductOffer(product),
            status: 'SUCCEEDED',
            provider: 'GOOGLE',
            googleOrderId: normalizedOrderId,
            iapReceiptData: purchaseToken,
            attribution: accountAttribution(owner),
          },
        });

        // Fulfill the purchase
        await this.fulfillPurchase(tx, purchase, product, owner?.isDeleted);
        return purchase;
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }

      const existingPurchase = await prisma.oneTimePurchase.findFirst({
        where: {
          provider: 'GOOGLE',
          OR: [
            ...(normalizedOrderId ? [{ googleOrderId: normalizedOrderId }] : []),
            { iapReceiptData: purchaseToken },
          ],
        },
      });
      this.logExistingIapPurchase('Google', purchaseReference, user.id, existingPurchase);
      if (existingPurchase?.status === 'SUCCEEDED') {
        await this.enrichStorePurchase(existingPurchase, product, 'google_iap', purchaseReference, evidence);
        await this.finalizeGooglePlayPurchase(existingPurchase, product, productId, purchaseToken, packageName);
      }
      return;
    }

    await this.trackStorePurchase(purchase, product, 'google_iap', purchaseReference);
    await this.finalizeGooglePlayPurchase(purchase, product, productId, purchaseToken, packageName);

    logger.info(`Processed Google purchase: ${productId} for user ${user.id}`);
  }

  private async enrichStorePurchase(
    purchase: OneTimePurchase, product: Product, provider: 'apple_iap' | 'google_iap',
    reference: string, evidence?: GoogleOrderEvidence,
  ) {
    const money = storeMoney(evidence, purchase.currency);
    if (!money.amountVerified || purchase.amountVerified) return;
    const updated = await prisma.oneTimePurchase.updateMany({
      where: { id: purchase.id, amountVerified: false, status: 'SUCCEEDED' },
      data: money,
    });
    if (updated.count) await this.trackStorePurchase({ ...purchase, ...money }, product, provider, reference);
  }

  private async trackStorePurchase(
    purchase: OneTimePurchase, product: Product, provider: 'apple_iap' | 'google_iap', reference: string,
  ) {
    if (!purchase.amountVerified || purchase.amountCents <= 0) return;
    const offer = purchase.acceptedOffer as ProductOffer | null;
    await trackPurchaseCompleted({
      user: { id: purchase.userId, attribution: purchase.attribution },
      attribution: purchase.attribution,
      insertId: buildAnalyticsInsertId('purchase', 'one_time', provider, reference),
      purchaseKind: 'one_time',
      provider,
      productId: purchase.productId,
      providerProductId: provider === 'apple_iap'
        ? offer?.appleProductId ?? product.appleProductId
        : offer?.googleProductId ?? product.googleProductId,
      productName: offer?.name ?? product.name,
      priceCents: purchase.amountCents,
      currency: purchase.currency,
      isConsumable: offer?.isConsumable,
      value: offer?.effect.grantedCredits,
    });
  }

  private async finalizeGooglePlayPurchase(
    purchase: OneTimePurchase,
    product: Product,
    productId: string,
    purchaseToken: string,
    packageName?: string,
  ): Promise<void> {
    const resolvedPackageName = packageName || process.env.GOOGLE_PLAY_PACKAGE_NAME;

    if (!resolvedPackageName) {
      logger.warn('Google package name unavailable; skipping Google Play product acknowledgement/consumption');
      return;
    }

    if (purchase.googleCompletedAt) return;
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "OneTimePurchase" WHERE "id" = ${purchase.id} FOR UPDATE`;
      const current = await tx.oneTimePurchase.findUniqueOrThrow({ where: { id: purchase.id } });
      if (current.googleCompletedAt || current.status !== 'SUCCEEDED') return;
      const offer = current.acceptedOffer as ProductOffer | null;
      await this.getIapSubscriptionService().finalizeGoogleProductPurchase(
        resolvedPackageName,
        offer?.googleProductId ?? productId,
        purchaseToken,
        offer?.isConsumable ?? product.isConsumable,
      );
      await tx.oneTimePurchase.update({
        where: { id: current.id }, data: { googleCompletedAt: new Date() },
      });
    }, { timeout: 30_000 });
  }

  async createAdminPurchases(
    userId: string,
    product: Product,
    quantity: number = 1,
    transactionClient?: any,
  ): Promise<OneTimePurchase[]> {
    const createPurchases = async (tx: any) => {
      const purchases: OneTimePurchase[] = [];

      for (let index = 0; index < quantity; index += 1) {
        const purchase = await tx.oneTimePurchase.create({
          data: {
            userId,
            productId: product.id,
            acceptedOffer: snapshotProductOffer(product),
            amountCents: product.priceCents,
            amountVerified: false,
            currency: product.currency,
            status: 'SUCCEEDED',
            provider: 'ADMIN',
            attribution: undefined,
          },
        });

        purchases.push(await this.fulfillPurchase(tx, purchase, product));
      }

      return purchases;
    };

    if (transactionClient) {
      return createPurchases(transactionClient);
    }

    return prisma.$transaction(createPurchases);
  }

  async fulfillPurchase(
    tx: Prisma.TransactionClient,
    purchase: OneTimePurchase,
    product: Product,
    accountDeleted = false,
  ): Promise<OneTimePurchase> {
    const intended = (purchase.acceptedOffer as ProductOffer | null)?.effect;
    const acceptedEffect = intended ?? (purchase.awaitingFulfillment && purchase.grantedCredits !== null
      ? {
          grantedCredits: purchase.grantedCredits,
          grantedPremiumPack: purchase.grantedPremiumPack,
          grantedFeatureKey: purchase.grantedFeatureKey,
        }
      : resolvePurchaseEffect(product));
    const effect = accountDeleted
      ? { grantedCredits: 0, grantedPremiumPack: false, grantedFeatureKey: null }
      : acceptedEffect;
    await tx.oneTimePurchase.update({
      where: { id: purchase.id },
      data: { ...effect, awaitingFulfillment: false },
    });
    if (effect.grantedCredits > 0) {
      await this.addCreditsToUser(tx, purchase.userId, effect.grantedCredits);
    }
    return { ...purchase, ...effect, awaitingFulfillment: false };
  }

  async fulfillStripePurchase(paymentIntentId: string, purchaseId?: string | null): Promise<void> {
    const purchase = await this.findStripePurchaseForPaymentIntent(paymentIntentId, purchaseId);

    if (!purchase || (purchase.status === 'SUCCEEDED' && !purchase.awaitingFulfillment) || !purchase.product) {
      return;
    }

    const completion = await this.markStripePurchaseSucceeded(
      purchase,
      purchase.product,
      purchase.stripePaymentIntentId === paymentIntentId ? undefined : paymentIntentId,
    );

    if (!completion.fulfilled) {
      return;
    }

    await this.trackStripeOneTimePurchaseCompleted({
      id: purchase.userId,
      attribution: completion.purchase.attribution,
    }, completion.purchase, purchase.product, paymentIntentId);
  }

  async finalizeStripePurchase(
    userId: string,
    purchaseId: string,
  ): Promise<{ purchase: OneTimePurchaseWithProduct; paymentIntent: any }> {
    const purchase = await prisma.oneTimePurchase.findFirst({
      where: {
        id: purchaseId,
        userId,
        provider: 'STRIPE',
      },
      include: { product: true },
    });

    if (!purchase) {
      throw new NotFoundError('Purchase not found');
    }

    if (!purchase.stripePaymentIntentId) {
      throw new ConflictError('The payment has not reached Stripe yet', 'REQUEST_IN_PROGRESS');
    }

    const paymentIntent = await this.stripeService.retrievePaymentIntent(
      purchase.stripePaymentIntentId,
    );

    if (paymentIntent.status === 'succeeded' && (purchase.status !== 'SUCCEEDED' || purchase.awaitingFulfillment)) {
      if (!purchase.product) {
        throw new Error('Purchase product not found');
      }

      await this.fulfillStripePurchase(paymentIntent.id, purchase.id);
    } else if (
      purchase.status !== 'SUCCEEDED' &&
      (paymentIntent.status === 'requires_payment_method' || paymentIntent.status === 'canceled')
    ) {
      await this.failPendingPurchase(purchase.id);
    }

    const refreshedPurchase = await prisma.oneTimePurchase.findFirst({
      where: {
        id: purchase.id,
        userId,
      },
      include: { product: true },
    });

    return {
      purchase: refreshedPurchase ?? purchase,
      paymentIntent,
    };
  }

  private async addCreditsToUser(
    tx: any,
    userId: string,
    credits: number
  ): Promise<void> {
    // Update user credits directly
    await tx.user.updateMany({
      where: { id: userId, isDeleted: false },
      data: {
        credits: {
          increment: credits,
        },
      },
    });

    logger.info(`Added ${credits} credits to user ${userId}`);
  }

  async consumeCredits(userId: string, amount: number): Promise<boolean> {
    if (!Number.isInteger(amount) || amount <= 0) {
      throw new Error('Credit amount must be a positive integer');
    }

    // Check and decrement in one statement, so parallel calls cannot overspend.
    const result = await prisma.user.updateMany({
      where: { id: userId, credits: { gte: amount } },
      data: { credits: { decrement: amount } },
    });

    return result.count === 1;
  }
}
