import { logger } from '../lib/logger';
import { createHash, randomUUID } from 'crypto';
import prisma from '../lib/database';

type PaymentWebhookProvider = 'STRIPE' | 'APPLE' | 'GOOGLE';
type WebhookEventStatus = 'PROCESSING' | 'PROCESSED' | 'FAILED';
type WebhookEventClaimResult = { claimToken: string } | 'ALREADY_PROCESSED' | 'IN_PROGRESS';

const PROCESSING_STALE_MS = 15 * 60 * 1000;

interface WebhookEventDescriptor {
  provider: PaymentWebhookProvider;
  eventId: string;
  eventType: string;
}

export function buildWebhookEventHash(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value) ?? String(value))
    .digest('hex');
}

export function isUniqueConstraintError(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: unknown }).code === 'P2002',
  );
}

function normalizeErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 1000);
}

export class WebhookEventIdempotencyService {
  async processOnce(
    descriptor: WebhookEventDescriptor,
    handler: () => Promise<boolean>,
  ): Promise<boolean> {
    const claimResult = await this.claimEvent(descriptor);
    if (claimResult === 'ALREADY_PROCESSED') {
      return true;
    }

    if (claimResult === 'IN_PROGRESS') {
      return false;
    }

    try {
      const success = await handler();
      if (success) {
        return await this.markEvent(descriptor, claimResult.claimToken, 'PROCESSED');
      } else {
        await this.markEvent(
          descriptor,
          claimResult.claimToken,
          'FAILED',
          new Error('Webhook handler returned false'),
        );
      }

      return success;
    } catch (error) {
      await this.markEvent(descriptor, claimResult.claimToken, 'FAILED', error);
      throw error;
    }
  }

  private async claimEvent(
    descriptor: WebhookEventDescriptor,
  ): Promise<WebhookEventClaimResult> {
    const model = prisma.processedWebhookEvent;
    const claimToken = randomUUID();

    try {
      await model.create({
        data: {
          ...descriptor,
          status: 'PROCESSING',
          claimToken,
        },
      });
      return { claimToken };
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }
    }

    const existing = await model.findUnique({
      where: {
        provider_eventId: {
          provider: descriptor.provider,
          eventId: descriptor.eventId,
        },
      },
    });

    if (!existing) {
      return 'IN_PROGRESS';
    }

    if (existing.status === 'PROCESSED') {
      logger.info(
        `${descriptor.provider} webhook event already processed: ${descriptor.eventId}`,
      );
      return 'ALREADY_PROCESSED';
    }

    const staleCutoff = new Date(Date.now() - PROCESSING_STALE_MS);
    const canRetry =
      existing.status === 'FAILED' ||
      (existing.status === 'PROCESSING' && existing.updatedAt < staleCutoff);

    if (!canRetry) {
      logger.info(
        `${descriptor.provider} webhook event is already being processed: ${descriptor.eventId}`,
      );
      return 'IN_PROGRESS';
    }

    const result = await model.updateMany({
      where: {
        provider: descriptor.provider,
        eventId: descriptor.eventId,
        status: existing.status,
        claimToken: existing.claimToken,
        ...(existing.status === 'PROCESSING'
          ? { updatedAt: { lt: staleCutoff } }
          : {}),
      },
      data: {
        eventType: descriptor.eventType,
        status: 'PROCESSING',
        claimToken,
        errorMessage: null,
        processedAt: null,
      },
    });

    if (result.count === 1) {
      return { claimToken };
    }

    const current = await model.findUnique({
      where: {
        provider_eventId: {
          provider: descriptor.provider,
          eventId: descriptor.eventId,
        },
      },
    });

    if (current?.status === 'PROCESSED') {
      return 'ALREADY_PROCESSED';
    }

    return 'IN_PROGRESS';
  }

  private async markEvent(
    descriptor: WebhookEventDescriptor,
    claimToken: string,
    status: Exclude<WebhookEventStatus, 'PROCESSING'>,
    error?: unknown,
  ): Promise<boolean> {
    const result = await prisma.processedWebhookEvent.updateMany({
      where: {
        provider: descriptor.provider,
        eventId: descriptor.eventId,
        status: 'PROCESSING',
        claimToken,
      },
      data: {
        eventType: descriptor.eventType,
        status,
        processedAt: status === 'PROCESSED' ? new Date() : null,
        errorMessage: status === 'FAILED' ? normalizeErrorMessage(error) : null,
      },
    });
    if (result.count > 0) return true;
    const current = await prisma.processedWebhookEvent.findUnique({
      where: { provider_eventId: { provider: descriptor.provider, eventId: descriptor.eventId } },
    });
    return current?.status === 'PROCESSED';
  }
}
