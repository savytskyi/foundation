import type { Prisma, User } from '../lib/prisma';

/** Login identifiers are stored and compared in exactly one form. */
export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** E.164 (+15551234567). Returns null when the country code is missing or the number is not plausible. */
export function normalizePhoneNumber(value: string): string | null {
  const compact = value.trim().replace(/[\s().-]/g, '').replace(/^00/, '+');
  return /^\+[1-9]\d{6,14}$/.test(compact) ? compact : null;
}

/** Marks the current address verified, but only if it is the address the proof was issued for. */
export async function markEmailVerified(
  tx: Prisma.TransactionClient,
  userId: string,
  email: string,
): Promise<boolean> {
  const { count } = await tx.user.updateMany({
    where: { id: userId, email: normalizeEmail(email) },
    data: { emailVerified: true, emailVerifiedAt: new Date() },
  });
  return count === 1;
}


/** Applies a proven e-mail change and voids every other pending link for the account. */
export async function applyEmailChange(
  tx: Prisma.TransactionClient,
  userId: string,
  email: string,
): Promise<User> {
  await tx.emailVerification.deleteMany({ where: { userId, isUsed: false } });

  return tx.user.update({
    where: { id: userId },
    data: { email: normalizeEmail(email), emailVerified: true, emailVerifiedAt: new Date() },
  });
}
