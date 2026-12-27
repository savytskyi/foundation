import type { User } from '../lib/prisma';
import prisma from '../lib/database';
import { readConsent } from '../utils/consent';
import { toNullableJson } from '../utils/json';
import { mergeAttributionPayload, pickConsentedAttribution, sanitizeAttributionPayload } from './attributionService';
import { lockAccount, requireCurrentSession } from './currentAccount';

/** Applies incoming attribution only within the consent epoch the request started in. */
export async function saveUserAttribution(user: User, incoming: unknown): Promise<User> {
  if (!sanitizeAttributionPayload(incoming)) return user;
  return prisma.$transaction(async (tx) => {
    const current = requireCurrentSession(await lockAccount(tx, user.id), user.tokenVersion);
    if (user.consentUpdatedAt?.getTime() !== current.consentUpdatedAt?.getTime()) return current;
    const consent = readConsent(current);
    const attribution = pickConsentedAttribution(incoming, consent);
    if (!attribution) return current;

    return tx.user.update({
      where: { id: user.id },
      data: { attribution: toNullableJson(pickConsentedAttribution(mergeAttributionPayload(current.attribution, attribution), consent)) },
    });
  });
}
