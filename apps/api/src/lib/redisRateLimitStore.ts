import { logger } from './logger';
import type { IncrementResponse, Options, Store } from 'express-rate-limit';
import { ServiceUnavailableError } from './errors';
import { getRedisClient as connectToRedis, isRedisConfigured } from './redis';

/** Limits protect logins and paid SMS, so an outage refuses the request instead of dropping the limit. */
async function withRedis<T>(
  command: (client: Awaited<ReturnType<typeof connectToRedis>>) => Promise<T>,
): Promise<T> {
  try {
    return await command(await connectToRedis());
  } catch (error) {
    logger.error('Rate limit store unavailable:', error instanceof Error ? error.message : error);
    throw new ServiceUnavailableError('This service is temporarily unavailable. Please try again shortly.');
  }
}

export class RedisRateLimitStore implements Store {
  localKeys = false;
  prefix: string;

  private windowMs = 60 * 1000;

  constructor(prefix: string) {
    this.prefix = prefix.endsWith(':') ? prefix : `${prefix}:`;
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  async get(key: string): Promise<IncrementResponse | undefined> {
    const redisKey = this.key(key);
    const [hits, ttlMs] = await withRedis((client) => Promise.all([
      client.get(redisKey),
      client.pTTL(redisKey),
    ]));

    if (hits === null) {
      return undefined;
    }

    return {
      totalHits: Number.parseInt(hits, 10) || 0,
      resetTime: this.resetTimeFromTtl(ttlMs),
    };
  }

  async increment(key: string): Promise<IncrementResponse> {
    const redisKey = this.key(key);

    return withRedis(async (client) => {
      const totalHits = await client.incr(redisKey);
      let ttlMs = await client.pTTL(redisKey);

      if (totalHits === 1 || ttlMs < 0) {
        await client.pExpire(redisKey, this.windowMs);
        ttlMs = this.windowMs;
      }

      return {
        totalHits,
        resetTime: this.resetTimeFromTtl(ttlMs),
      };
    });
  }

  async decrement(key: string): Promise<void> {
    const redisKey = this.key(key);

    await withRedis(async (client) => {
      if (await client.decr(redisKey) <= 0) {
        await client.del(redisKey);
      }
    });
  }

  async resetKey(key: string): Promise<void> {
    await withRedis((client) => client.del(this.key(key)));
  }

  private key(key: string): string {
    return `${this.prefix}${key}`;
  }

  private resetTimeFromTtl(ttlMs: number): Date | undefined {
    return ttlMs > 0 ? new Date(Date.now() + ttlMs) : undefined;
  }
}

export const createRedisRateLimitStore = (prefix: string): Store | undefined => {
  if (process.env.NODE_ENV === 'test' && process.env.REDIS_RATE_LIMITS_IN_TEST !== 'true') {
    return undefined;
  }

  if (!isRedisConfigured()) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('REDIS_URL must be configured in production for auth rate limits');
    }

    return undefined;
  }

  return new RedisRateLimitStore(prefix);
};
