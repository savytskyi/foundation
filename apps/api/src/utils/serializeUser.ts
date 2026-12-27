import type { User } from '../lib/prisma';
import { readConsent } from './consent';

/** The signed-in user as every client reads it. Never return a database row directly: it holds hashes and secrets. */
export function returnUserValues(user: User) {
  return {
    id: user.id,
    email: user.email,
    phoneNumber: user.phoneNumber,
    name: user.name,
    profilePhotoUrl: user.profilePhotoUrl,
    appleId: user.appleId,
    googleId: user.googleId,
    facebookId: user.facebookId,
    bio: user.bio,
    birthdate: user.birthdate,
    emailVerified: user.emailVerified,
    hasPassword: Boolean(user.passwordHash),
    /** Null when the user was never asked. */
    consent: readConsent(user),
  };
}

/** The shorter form of the settings endpoints, which say only whether a provider is connected. */
export function serializeSettingsUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    phoneNumber: user.phoneNumber,
    name: user.name,
    profilePhotoUrl: user.profilePhotoUrl,
  };
}

export function serializeConnectedAccounts(user: User) {
  return {
    googleId: user.googleId ? 'connected' : null,
    appleId: user.appleId ? 'connected' : null,
    facebookId: user.facebookId ? 'connected' : null,
  };
}
