import type { User } from '../lib/prisma';

type Credentials = Pick<User, 'phoneNumber' | 'email' | 'passwordHash' | 'googleId' | 'appleId' | 'facebookId'>;

/** Password login needs an identifier, and email by itself does not authenticate. */
export function hasSignInMethod(credentials: Credentials): boolean {
  return Boolean(credentials.phoneNumber || (credentials.email && credentials.passwordHash)
    || credentials.googleId || credentials.appleId || credentials.facebookId);
}
