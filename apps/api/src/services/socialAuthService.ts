import { claimUnverifiedAccount } from './claimUnverifiedAccount';
import { currentSessionWhere, handleEndedSession } from './currentAccount';
import type { Prisma, User } from '../lib/prisma';
import prisma from '../lib/database';
import { UnauthorizedError } from '../lib/errors';
import type { Consent } from '../utils/consent';
import { normalizeEmail } from '../utils/identity';
import { isUserEnabled } from '../utils/userStatus';
import { AppleAuthService } from './appleAuthService';
import { newAccountConsent } from './consentService';
import { FacebookAuthService } from './facebookAuthService';
import { GoogleAuthService } from './googleAuthService';
import { TokenService } from './tokenService';
import { trackAuthenticatedUser } from './userAnalyticsService';
import { saveUserAttribution } from './userAttributionService';

interface SocialUserData {
  email?: string;
  emailVerified?: boolean;
  name?: string;
  profilePhotoUrl?: string;
  googleId?: string;
  appleId?: string;
  facebookId?: string;
}

export const SOCIAL_ID_FIELDS = {
  google: 'googleId',
  apple: 'appleId',
  facebook: 'facebookId',
} as const;

export type SocialProvider = keyof typeof SOCIAL_ID_FIELDS;

const DEFAULT_NAMES: Record<SocialProvider, string> = {
  google: 'Google User',
  apple: 'Apple User',
  facebook: 'Facebook User',
};

type SocialCredentials = {
  authToken: string;
  /** Apple sends the name to the client only, and only the first time. */
  name?: string;
  nonce?: string;
};

export function isSocialProvider(value: unknown): value is SocialProvider {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SOCIAL_ID_FIELDS, value);
}

/** Only an address the provider vouches for may identify or link an account. */
export function getTrustedEmail(userData: { email?: string; emailVerified?: boolean }): string | undefined {
  return userData.email && userData.emailVerified === true ? normalizeEmail(userData.email) : undefined;
}

/** Asks the provider who the token belongs to. Null when the token is not valid. */
export async function verifySocialToken(
  provider: SocialProvider,
  { authToken, name, nonce }: SocialCredentials,
): Promise<SocialUserData | null> {
  switch (provider) {
    case 'google':
      return new GoogleAuthService().validateToken(authToken);
    case 'apple':
      return new AppleAuthService().validateToken(authToken, name, nonce);
    case 'facebook':
      return nonce === undefined
        ? new FacebookAuthService().validateToken(authToken)
        : new FacebookAuthService().validateToken(authToken, nonce);
    default:
      return null;
  }
}

function assertEnabled(user: User): void {
  if (!isUserEnabled(user)) {
    throw new UnauthorizedError('User not found or inactive');
  }
}

async function linkAccountWithSameEmail(
  user: User,
  provider: SocialProvider,
  userData: SocialUserData,
  name: string | undefined,
): Promise<User> {
  const data: Prisma.UserUpdateInput = {
    [SOCIAL_ID_FIELDS[provider]]: userData[SOCIAL_ID_FIELDS[provider]],
    ...(provider === 'apple'
      ? name && { name: user.name || name }
      : { profilePhotoUrl: user.profilePhotoUrl || userData.profilePhotoUrl }),
  };

  return user.emailVerified
    ? prisma.user.update({ where: { ...currentSessionWhere(user), AND: { email: user.email } }, data }).catch(handleEndedSession)
    // The address was never proven until now, so whoever registered it loses access.
    : prisma.$transaction((tx) => claimUnverifiedAccount(tx, user, data));
}

async function createSocialUser(
  provider: SocialProvider,
  userData: SocialUserData,
  name: string | undefined,
  consent: ReturnType<typeof newAccountConsent>,
): Promise<User> {
  const trustedEmail = getTrustedEmail(userData);
  const chosenName = provider === 'apple' ? name || userData.name : userData.name;

  return prisma.user.create({
    data: {
      email: trustedEmail || null,
      name: chosenName || DEFAULT_NAMES[provider],
      ...(trustedEmail && { emailVerified: true, emailVerifiedAt: new Date() }),
      [SOCIAL_ID_FIELDS[provider]]: userData[SOCIAL_ID_FIELDS[provider]],
      ...(provider !== 'apple' && userData.profilePhotoUrl && { profilePhotoUrl: userData.profilePhotoUrl }),
      ...consent,
    },
  });
}

function whereSocialId(provider: SocialProvider, id: string): Prisma.UserWhereUniqueInput {
  switch (provider) {
    case 'google': return { googleId: id };
    case 'apple': return { appleId: id };
    case 'facebook': return { facebookId: id };
  }
}

async function findSocialUser(
  provider: SocialProvider,
  socialId: string,
  userData: SocialUserData,
  name: string | undefined,
  attribution: unknown,
): Promise<User | null> {
  const known = await prisma.user.findUnique({
    where: whereSocialId(provider, socialId),
  });
  if (known) {
    assertEnabled(known);
    return saveUserAttribution(known, attribution);
  }

  const trustedEmail = getTrustedEmail(userData);
  const sameEmail = trustedEmail
    ? await prisma.user.findUnique({ where: { email: trustedEmail } })
    : null;
  if (!sameEmail) {
    return null;
  }

  assertEnabled(sameEmail);
  return saveUserAttribution(await linkAccountWithSameEmail(sameEmail, provider, userData, name), attribution);
}

/** Signs in with a provider: finds the account, links it by a proven address, or creates it. */
export async function signInWithProvider(
  provider: SocialProvider,
  { attribution, consent, ...credentials }: SocialCredentials & { attribution?: unknown; consent?: Consent },
) {
  const userData = await verifySocialToken(provider, credentials);
  if (!userData) {
    throw new UnauthorizedError('Token validation failed');
  }
  const socialId = userData[SOCIAL_ID_FIELDS[provider]];
  if (!socialId) {
    throw new UnauthorizedError('Failed to create or find user');
  }

  const existing = await findSocialUser(provider, socialId, userData, credentials.name, attribution);
  const user = existing ?? await createSocialUser(
    provider, userData, credentials.name, newAccountConsent(consent, attribution),
  );
  if (!user) {
    throw new UnauthorizedError('Failed to create or find user');
  }

  const isNewUser = !existing;
  const tokens = TokenService.generateTokens(user);
  await trackAuthenticatedUser({ user, authMethod: provider, isNewUser });

  return { user, isNewUser, tokens };
}
