import prisma from '../lib/database';
import { Prisma, type User } from '../lib/prisma';
import { readConsent, type Consent } from '../utils/consent';
import { toNullableJson } from '../utils/json';
import { pickConsentedAttribution } from './attributionService';
import { lockAccount, requireCurrentSession, sessionEnded } from './currentAccount';

const toColumns = ({ analytics, marketing }: Consent) => ({
  analyticsConsent: analytics,
  marketingConsent: marketing,
  consentUpdatedAt: new Date(),
});

/** This accepts the account read under its transaction lock. */
export function accountAttribution(user: User | null, source: unknown = user?.attribution) {
  return user && !user.isDeleted ? pickConsentedAttribution(source, readConsent(user)) ?? undefined : undefined;
}

/**
 * What a visitor chose before signing up belongs to the new account. An existing account keeps its own choice:
 * somebody else may have made the one in this browser.
 */
export function newAccountConsent(consent: Consent | undefined, attribution: unknown) {
  return consent
    ? { ...toColumns(consent), attribution: pickConsentedAttribution(attribution, consent) ?? undefined }
    : {};
}

export async function scrubFinancialAttribution(tx: Prisma.TransactionClient, userId: string, consent: Consent | null) {
  const analytics = consent?.analytics ?? false;
  const marketing = consent?.marketing ?? false;
  // Table names are fixed here. The SQL filter also handles the populated database upgrade.
  for (const table of ['"Subscription"', '"Transaction"', '"OneTimePurchase"']) {
    await tx.$executeRaw`
      UPDATE ${Prisma.raw(table)}
      SET "attribution" = filter_account_attribution("attribution", ${analytics}, ${marketing})
      WHERE "userId" = ${userId} AND "attribution" IS NOT NULL
        AND "attribution" IS DISTINCT FROM filter_account_attribution("attribution", ${analytics}, ${marketing})
    `;
  }
}

/** Saves the choice and deletes everything stored that it does not allow. */
export async function saveConsent(userId: string, consent: Consent, tokenVersion?: number): Promise<Consent> {
  await prisma.$transaction(async (tx) => {
    const user = await lockAccount(tx, userId);
    if (!user || user.isDeleted) throw sessionEnded();
    if (tokenVersion !== undefined) requireCurrentSession(user, tokenVersion);

    // Advance the consent epoch only when the choice changes.
    const changed = consent.analytics !== user.analyticsConsent || consent.marketing !== user.marketingConsent;
    await tx.user.update({
      where: { id: userId },
      data: {
        ...(changed && {
          ...toColumns(consent),
          consentUpdatedAt: new Date(Math.max(Date.now(), (user.consentUpdatedAt?.getTime() ?? 0) + 1)),
        }),
        attribution: toNullableJson(pickConsentedAttribution(user.attribution, consent)),
      },
    });
    if (!consent.analytics || !consent.marketing) await scrubFinancialAttribution(tx, userId, consent);
  });

  return consent;
}
