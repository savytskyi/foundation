import prisma from '../lib/database';
import { TokenService } from './tokenService';
import type { JWTPayload } from '../types';

function readToken(token: unknown, type: 'access' | 'refresh'): JWTPayload | null {
  if (typeof token !== 'string') {
    return null;
  }
  try {
    return TokenService.verifyToken(token, type);
  } catch {
    return null;
  }
}

/**
 * Ends every session of the user who holds one of these tokens. The refresh
 * token is enough, because the access token has often expired by the time
 * somebody logs out. An outdated token changes nothing, so an old copy cannot
 * be used to log somebody out again and again.
 */
export async function endSessions(accessToken: unknown, refreshToken: unknown): Promise<void> {
  const session = readToken(refreshToken, 'refresh') ?? readToken(accessToken, 'access');
  if (!session || session.tokenVersion === undefined) {
    return;
  }

  await prisma.$transaction(async (tx) => {
    const { count } = await tx.user.updateMany({
      where: { id: session.userId, tokenVersion: session.tokenVersion },
      data: { tokenVersion: { increment: 1 } },
    });
    if (count) {
      await tx.devicePushToken.updateMany({
        where: { userId: session.userId, isActive: true },
        data: { isActive: false },
      });
    }
  });
}
