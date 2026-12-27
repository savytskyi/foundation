import prisma from '../lib/database';
import { logger } from '../lib/logger';
import { readConsent } from '../utils/consent';
import {
  buildAttributionEventProperties,
  buildAttributionSetOnceProperties,
  getAttributionAnonymousId,
  pickConsentedAttribution,
} from './attributionService';
import { capturePostHogEvent, isPostHogConfigured } from './posthogService';

/** The ID is the only thing about the person that leaves the API. Never add a name or an address here. */
interface AnalyticsUser {
  id: string;
  attribution?: unknown;
}

interface TrackAuthenticatedUserInput {
  user: AnalyticsUser;
  authMethod: string;
  isNewUser: boolean;
}

interface TrackPurchaseCompletedInput {
  user: AnalyticsUser;
  attribution?: unknown;
  insertId?: string;
  purchaseKind: 'one_time' | 'subscription';
  provider: string;
  productId: string;
  providerProductId?: string | null;
  productName: string;
  priceCents: number;
  currency: string;
  duration?: string | null;
  planId?: string | null;
  subscriptionId?: string | null;
  isConsumable?: boolean;
  value?: number;
}

function trimString(value: string | null | undefined): string | undefined {
  const normalizedValue = value?.trim();
  return normalizedValue ? normalizedValue : undefined;
}

/**
 * Read for every event, not taken from the caller: webhooks and long purchases know the user from before a withdrawal.
 */
async function getAnalyticsContext(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { analyticsConsent: true, marketingConsent: true, isDeleted: true, attribution: true },
  });
  const consent = user && !user.isDeleted ? readConsent(user) : null;
  return consent?.analytics ? { attribution: pickConsentedAttribution(user?.attribution, consent) } : null;
}

export function buildAnalyticsInsertId(
  ...parts: Array<string | number | null | undefined>
): string | undefined {
  const normalizedParts = parts
    .map((part) => {
      if (typeof part === 'number') {
        return Number.isFinite(part) ? String(part) : undefined;
      }

      return trimString(part);
    })
    .filter((part): part is string => Boolean(part));

  return normalizedParts.length > 0 ? normalizedParts.join(':') : undefined;
}

async function sendProfile(userId: string, attribution: unknown): Promise<void> {
  const personProperties = buildAttributionEventProperties(attribution);
  const setOnceProperties = buildAttributionSetOnceProperties(attribution);
  const anonymousId = getAttributionAnonymousId(attribution);

  if (Object.keys(personProperties).length === 0) {
    return;
  }

  const isAnonymousVisitor = Boolean(anonymousId) && anonymousId !== userId;
  await capturePostHogEvent({
    distinctId: userId,
    event: isAnonymousVisitor ? '$identify' : 'user_profile_synced',
    properties: {
      ...(isAnonymousVisitor ? { $anon_distinct_id: anonymousId } : {}),
      $set: personProperties,
      ...(Object.keys(setOnceProperties).length > 0
        ? { $set_once: setOnceProperties }
        : {}),
    },
  });
}

/** Sends nothing unless PostHog is configured and this user agreed. A failure never reaches the user. */
async function sendForUser(
  user: AnalyticsUser,
  failure: string,
  event?: { event: string; properties: Record<string, unknown> },
): Promise<void> {
  if (!isPostHogConfigured()) {
    return;
  }

  try {
    const current = await getAnalyticsContext(user.id);
    if (!current) return;
    if (current.attribution) await sendProfile(user.id, current.attribution);

    if (event) {
      // Profile delivery can wait on a remote provider. Re-read before starting the next request.
      const eventContext = current.attribution ? await getAnalyticsContext(user.id) : current;
      if (!eventContext) return;
      await capturePostHogEvent({
        distinctId: user.id,
        event: event.event,
        properties: { ...event.properties, ...buildAttributionEventProperties(eventContext.attribution) },
      });
    }
  } catch (error) {
    logger.error(failure, error);
  }
}

export async function syncUserAnalyticsProfile(user: AnalyticsUser): Promise<void> {
  await sendForUser(user, 'Failed to sync PostHog user profile:');
}

export async function trackAuthenticatedUser({
  user,
  authMethod,
  isNewUser,
}: TrackAuthenticatedUserInput): Promise<void> {
  await sendForUser(user, 'Failed to track authenticated user analytics:', {
    event: isNewUser ? 'signup_success' : 'login_success',
    properties: { auth_method: authMethod, is_new_user: isNewUser },
  });
}

export async function trackPurchaseCompleted({
  user,
  insertId,
  purchaseKind,
  provider,
  productId,
  providerProductId,
  productName,
  priceCents,
  currency,
  duration,
  planId,
  subscriptionId,
  isConsumable,
  value,
}: TrackPurchaseCompletedInput): Promise<void> {
  const currencyCode = trimString(currency);
  const fractionDigits = currencyCode && /^[A-Z]{3}$/i.test(currencyCode)
    ? new Intl.NumberFormat('en', { style: 'currency', currency: currencyCode }).resolvedOptions().maximumFractionDigits ?? 2
    : 2;
  await sendForUser(
    user,
    'Failed to track purchase completed analytics:',
    {
      event: 'purchase_completed',
      properties: {
        $insert_id: insertId,
        purchase_kind: purchaseKind,
        provider,
        product_id: productId,
        provider_product_id: trimString(providerProductId),
        product_name: productName,
        price: priceCents / 10 ** fractionDigits,
        price_cents: priceCents,
        currency: currencyCode,
        duration: trimString(duration),
        plan_id: trimString(planId),
        subscription_id: trimString(subscriptionId),
        is_consumable: isConsumable,
        value,
      },
    },
  );
}
