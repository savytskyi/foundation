import { getSupportNotificationDestination } from '../config/providerConfiguration';
import { NotConfiguredError } from '../lib/errors';
import prisma from '../lib/database';
import { logger } from '../lib/logger';
import { EmailService } from './emailService';

const MAX_ATTEMPTS = 8;
const POLL_INTERVAL_MS = 30_000;
const DELIVERY_LEASE_MS = 60_000;

export async function deliverSupportNotification(id: string): Promise<void> {
  if (!getSupportNotificationDestination()) return;
  const now = new Date();
  const lease = new Date(now.getTime() + DELIVERY_LEASE_MS);
  const [claimed] = await prisma.supportRequest.updateManyAndReturn({
    where: {
      id,
      notificationSentAt: null,
      notificationFailedAt: null,
      OR: [{ notificationLeaseUntil: null }, { notificationLeaseUntil: { lte: now } }],
      notificationAttempts: { lt: MAX_ATTEMPTS },
      nextNotificationAt: { lte: now },
    },
    data: { notificationLeaseUntil: lease, notificationAttempts: { increment: 1 } },
  });
  if (!claimed) return;

  const where = { id, notificationLeaseUntil: lease, notificationAttempts: claimed.notificationAttempts };
  try {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: claimed.userId } });
    await new EmailService().sendSupportRequestEmail(claimed, user);
  } catch (error) {
    if (error instanceof NotConfiguredError) {
      await prisma.supportRequest.updateMany({
        where, data: { notificationLeaseUntil: null, notificationAttempts: { decrement: 1 } },
      });
      return;
    }
    const exhausted = claimed.notificationAttempts >= MAX_ATTEMPTS;
    logger.warn('Support notification delivery failed', { id, attempts: claimed.notificationAttempts, exhausted, error });
    await prisma.supportRequest.updateMany({
      where,
      data: {
        notificationLeaseUntil: null,
        notificationFailedAt: exhausted ? new Date() : null,
        nextNotificationAt: exhausted
          ? null
          : new Date(Date.now() + POLL_INTERVAL_MS * 2 ** (claimed.notificationAttempts - 1)),
      },
    });
    return;
  }
  await prisma.supportRequest.updateMany({
    where,
    data: { notificationSentAt: new Date(), nextNotificationAt: null, notificationLeaseUntil: null },
  });
}

export async function retrySupportNotifications(signal?: AbortSignal): Promise<void> {
  if (!getSupportNotificationDestination() || signal?.aborted) return;
  const now = new Date();
  const expired = await prisma.supportRequest.updateManyAndReturn({
    where: {
      notificationSentAt: null,
      notificationFailedAt: null,
      notificationAttempts: { gte: MAX_ATTEMPTS },
      notificationLeaseUntil: { lte: now },
    },
    data: { notificationFailedAt: now, nextNotificationAt: null, notificationLeaseUntil: null },
    select: { id: true },
  });
  for (const { id } of expired) {
    logger.warn('Support notification lease expired on the final attempt', { id });
  }

  const due = await prisma.supportRequest.findMany({
    where: {
      notificationSentAt: null,
      notificationFailedAt: null,
      notificationAttempts: { lt: MAX_ATTEMPTS },
      nextNotificationAt: { lte: now },
      OR: [{ notificationLeaseUntil: null }, { notificationLeaseUntil: { lte: now } }],
    },
    orderBy: { nextNotificationAt: 'asc' },
    select: { id: true },
    take: 20,
  });
  for (const { id } of due) {
    if (signal?.aborted) break;
    try {
      await deliverSupportNotification(id);
    } catch (error) {
      logger.error('Support notification retry failed', { id, error });
    }
  }
}

export function startSupportNotificationWorker(): () => Promise<void> {
  if (!getSupportNotificationDestination()) return async () => {};
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let inFlight: Promise<void>;
  const poll = () => {
    inFlight = retrySupportNotifications(controller.signal)
      .catch((error) => logger.error('Support notification polling failed', error))
      .finally(() => {
        if (!controller.signal.aborted) timer = setTimeout(poll, POLL_INTERVAL_MS).unref();
      });
  };
  poll();
  return async () => {
    controller.abort();
    clearTimeout(timer);
    await inFlight;
  };
}
