import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import type { User } from '../lib/prisma';
import prisma from '../lib/database';
import { findTotpStep } from '../utils/totp';

const PREFIX = 'enc:v1:';

function getKey(): Buffer | null {
  const secret = process.env.ADMIN_MFA_ENCRYPTION_KEY?.trim();
  return secret ? createHash('sha256').update(secret).digest() : null;
}

/** AES-256-GCM. Without a key (local development only) the secret is stored as it is. */
export function encryptAdminSecret(secret: string): string {
  const key = getKey();
  if (!key) {
    return secret;
  }

  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

function readAdminSecret(stored: string): string {
  if (!stored.startsWith(PREFIX)) {
    return stored; // Enrolled before encryption was introduced.
  }

  const key = getKey();
  if (!key) {
    throw new Error('ADMIN_MFA_ENCRYPTION_KEY is required to read admin MFA secrets');
  }

  const data = Buffer.from(stored.slice(PREFIX.length), 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
}

/**
 * Checks a TOTP code and remembers its time step.
 *
 * A code that was already used, for whatever purpose, cannot sign in: somebody
 * who watched it being typed gets nothing. Within a session that passed MFA,
 * consecutive actions may share the current code.
 */
export async function checkAdminTotp(
  user: Pick<User, 'id' | 'adminMfaSecret'>,
  code: unknown,
  { signIn = false }: { signIn?: boolean } = {},
): Promise<boolean> {
  if (!user.adminMfaSecret || typeof code !== 'string') {
    return false;
  }

  const secret = readAdminSecret(user.adminMfaSecret);
  const step = findTotpStep(secret, code);
  if (step === null) {
    return false;
  }

  // One conditional statement, so parallel attempts with the same code cannot both sign in.
  const { count } = await prisma.user.updateMany({
    where: {
      id: user.id,
      OR: [{ adminMfaLastStep: null }, { adminMfaLastStep: signIn ? { lt: step } : { lte: step } }],
    },
    data: {
      adminMfaLastStep: step,
      ...(user.adminMfaSecret.startsWith(PREFIX) ? {} : { adminMfaSecret: encryptAdminSecret(secret) }),
    },
  });
  return count === 1;
}
