import { Prisma, type User } from '../lib/prisma';
import { scrubFinancialAttribution } from './consentService';
import { requireCurrentSession, lockAccount } from './currentAccount';

/**
 * Applied when somebody proves they own the e-mail address of an account whose
 * address was never verified. Whoever registered the account may be someone
 * else, so every credential added before the proof stops working: password,
 * sessions, phone, linked social accounts, push devices and pending links.
 */
export async function claimUnverifiedAccount(
  tx: Prisma.TransactionClient,
  previous: User,
  data: Prisma.UserUpdateInput,
): Promise<User> {
  const userId = previous.id;
  requireCurrentSession(await lockAccount(tx, userId), previous.tokenVersion);
  await scrubFinancialAttribution(tx, userId, null);
  await tx.devicePushToken.deleteMany({ where: { userId } });
  await tx.emailVerification.deleteMany({ where: { userId } });

  return tx.user.update({
    where: { id: userId },
    data: {
      passwordHash: null,
      phoneNumber: null,
      googleId: null,
      appleId: null,
      facebookId: null,
      // Said by, and learned about, somebody else.
      attribution: Prisma.DbNull,
      analyticsConsent: null,
      marketingConsent: null,
      consentUpdatedAt: null,
      ...data,
      emailVerified: true,
      emailVerifiedAt: new Date(),
      tokenVersion: { increment: 1 },
    },
  });
}
