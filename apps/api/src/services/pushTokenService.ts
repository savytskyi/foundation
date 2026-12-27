import type { DevicePushToken, Prisma } from '../lib/prisma';
import prisma from '../lib/database';
import { lockAccount, requireCurrentSession, sessionEnded } from './currentAccount';
import { isUserEnabled } from '../utils/userStatus';
import { isUniqueConstraintError } from './webhookEventIdempotencyService';

type PushTokenRegistration = Pick<
  Prisma.DevicePushTokenUncheckedCreateInput,
  'userId' | 'token' | 'deviceIdentifier' | 'deviceType' | 'deviceName' | 'pollsCallStatus'
> & { pushType: DevicePushToken['pushType'] };

type RegisteredPushToken = { pushToken: DevicePushToken; isNew: boolean };

/** One phone, one owner: whoever signed in on it last gets its notifications. */
export async function registerDevicePushToken(registration: PushTokenRegistration, tokenVersion?: number): Promise<RegisteredPushToken> {
  try {
    return await storePushToken(registration, tokenVersion);
  } catch (error) {
    // A competing writer may have committed the ownership key. Retry the whole transfer.
    if (!isUniqueConstraintError(error)) {
      throw error;
    }
    return storePushToken(registration, tokenVersion);
  }
}

function storePushToken(registration: PushTokenRegistration, tokenVersion?: number): Promise<RegisteredPushToken> {
  const { userId, token, pushType, ...device } = registration;

  return prisma.$transaction(async (tx) => {
    // The pair is lockable even when it has never been registered. A hash collision only adds contention.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${token}), hashtext(${pushType}::text))`;
    const account = await lockAccount(tx, userId);
    if (!isUserEnabled(account)) throw sessionEnded();
    if (tokenVersion !== undefined) requireCurrentSession(account, tokenVersion);

    await tx.devicePushToken.updateMany({
      where: { token, pushType, userId: { not: userId }, isActive: true },
      data: { isActive: false },
    });

    const existing = await tx.devicePushToken.findFirst({ where: { userId, token, pushType } });
    if (existing) {
      const pushToken = await tx.devicePushToken.update({
        where: { id: existing.id },
        data: { ...device, pollsCallStatus: device.pollsCallStatus ?? false, pushType, isActive: true },
      });
      return { pushToken, isNew: false };
    }

    const pushToken = await tx.devicePushToken.create({ data: { userId, token, pushType, ...device } });
    return { pushToken, isNew: true };
  });
}

/** Shared recipient query for immediate and deferred notifications. */
export function findPushRecipients(userIds: string[], pushType?: DevicePushToken['pushType']) {
  return prisma.devicePushToken.findMany({
    where: {
      userId: { in: userIds }, pushType, isActive: true,
      user: { isDeleted: false, isActive: true, status: 'ACTIVE' },
    },
    select: { token: true, deviceType: true, pushType: true, pollsCallStatus: true },
  });
}
