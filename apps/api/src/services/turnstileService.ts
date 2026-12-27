import { BadRequestError, NotConfiguredError, ServiceUnavailableError } from '../lib/errors';
import { logger } from '../lib/logger';

type TurnstileSiteVerifyResponse = {
  success?: boolean;
  'error-codes'?: string[];
};

const TURNSTILE_SITE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TURNSTILE_TIMEOUT_MS = 5_000;
export const TEST_TURNSTILE_TOKEN = 'test-turnstile-token';

const getTurnstileSecret = (): string =>
  process.env.TURNSTILE_SECRET_KEY?.trim() ||
  process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY?.trim() ||
  '';

export const isTurnstileTokenValidForTest = (token: string): boolean =>
  process.env.NODE_ENV === 'test' && token === TEST_TURNSTILE_TOKEN;

export const verifyTurnstileToken = async (
  token: unknown,
  remoteIp?: string,
): Promise<void> => {
  if (typeof token !== 'string' || !token.trim()) {
    throw new BadRequestError('Human verification is required');
  }

  const trimmedToken = token.trim();

  if (isTurnstileTokenValidForTest(trimmedToken)) {
    return;
  }

  const secret = getTurnstileSecret();

  if (!secret) {
    logger.warn('Phone sign-in was refused: TURNSTILE_SECRET_KEY is not set.');
    throw new NotConfiguredError('Phone sign-in is not available on this server.');
  }

  const body = new URLSearchParams({
    secret,
    response: trimmedToken,
  });

  if (remoteIp) {
    body.set('remoteip', remoteIp);
  }

  let response: Response;
  try {
    response = await fetch(TURNSTILE_SITE_VERIFY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
      signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
    });
  } catch (error) {
    logger.error('Turnstile is unreachable:', error);
    throw new ServiceUnavailableError('Human verification is temporarily unavailable. Please try again.');
  }

  if (response.status >= 500) {
    logger.error(`Turnstile answered with status ${response.status}`);
    throw new ServiceUnavailableError('Human verification is temporarily unavailable. Please try again.');
  }

  if (!response.ok) {
    throw new BadRequestError('Human verification failed');
  }

  const result = await response.json() as TurnstileSiteVerifyResponse;

  if (!result.success) {
    throw new BadRequestError('Human verification failed');
  }
};
