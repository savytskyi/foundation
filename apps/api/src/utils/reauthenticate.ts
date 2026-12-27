import bcrypt from 'bcryptjs';
import type { User } from '../lib/prisma';
import { BadRequestError } from '../lib/errors';

/**
 * Required before a change to how an account is accessed (e-mail, phone, linking
 * a social account, deletion), so that a stolen session cannot take the account
 * over. Accounts without a password have nothing to confirm with.
 *
 * Answers 400 rather than 401: the session itself is fine, and clients log out on 401.
 */
export async function requireCurrentPassword(
  user: Pick<User, 'passwordHash'>,
  password: unknown,
): Promise<void> {
  if (!user.passwordHash) {
    return;
  }

  if (typeof password !== 'string' || !password) {
    throw new BadRequestError('Enter your current password to continue', 'PASSWORD_REQUIRED');
  }

  if (!(await bcrypt.compare(password, user.passwordHash))) {
    throw new BadRequestError('Invalid password', 'INVALID_PASSWORD');
  }
}
