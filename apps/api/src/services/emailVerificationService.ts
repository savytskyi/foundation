import type { EmailVerification, Prisma } from '../lib/prisma';
import { isUserEnabled } from '../utils/userStatus';
import { lockAccount } from './currentAccount';
import { BadRequestError } from '../lib/errors';

const INVALID_TOKEN = 'Invalid or expired verification token';

/**
 * Uses up a link that was sent by e-mail. Run it in the transaction that applies
 * the change: when two requests bring the same token, only one gets past here.
 */
export async function claimEmailToken(
  tx: Prisma.TransactionClient,
  token: string,
  userId?: string,
): Promise<EmailVerification> {
  const now = new Date();
  const usable = {
    ...(userId ? { userId } : {}),
    isUsed: false,
    expiresAt: { gt: now },
  };

  const verification = await tx.emailVerification.findFirst({ where: { token, ...usable } });
  if (!verification || !isUserEnabled(await lockAccount(tx, verification.userId))) {
    throw new BadRequestError(INVALID_TOKEN);
  }

  const { count } = await tx.emailVerification.updateMany({
    where: { id: verification.id, ...usable },
    data: { isUsed: true },
  });
  if (count !== 1) {
    throw new BadRequestError(INVALID_TOKEN);
  }

  return verification;
}
