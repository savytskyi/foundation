import { Prisma, type User } from '../lib/prisma';
import { UnauthorizedError } from '../lib/errors';
import { isUserEnabled } from '../utils/userStatus';

export function currentSessionWhere(user: Pick<User, 'id' | 'tokenVersion'>) {
  return { id: user.id, tokenVersion: user.tokenVersion, isDeleted: false, isActive: true, status: 'ACTIVE' as const };
}

export function sessionEnded(): UnauthorizedError {
  return new UnauthorizedError('This session has ended. Sign in again.');
}

export function requireCurrentSession(user: User | null, tokenVersion: number): User {
  if (!isUserEnabled(user) || user.tokenVersion !== tokenVersion) throw sessionEnded();
  return user;
}

export function handleEndedSession(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') throw sessionEnded();
  throw error;
}

/** Account lifecycle writers take the user lock before updating related rows. */
export async function lockAccount(tx: Prisma.TransactionClient, userId: string): Promise<User | null> {
  await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId} FOR NO KEY UPDATE`;
  return tx.user.findUnique({ where: { id: userId } });
}
