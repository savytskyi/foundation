import { logger } from './logger';
import { createClient } from 'redis';

type RedisClient = ReturnType<typeof createClient>;

const CONNECT_TIMEOUT_MS = 2_000;
const COMMAND_TIMEOUT_MS = 2_000;

let redisClient: RedisClient | null = null;
let redisConnectionPromise: Promise<RedisClient> | null = null;

export const isRedisConfigured = (): boolean => Boolean(process.env.REDIS_URL?.trim());

export const getRedisClient = async (): Promise<RedisClient> => {
  const redisUrl = process.env.REDIS_URL?.trim();

  if (!redisUrl) {
    throw new Error('REDIS_URL is not configured');
  }

  if (redisClient?.isReady) {
    return redisClient;
  }

  if (redisConnectionPromise) {
    return redisConnectionPromise;
  }

  const client = createClient({
    url: redisUrl,
    // Fail fast during an outage instead of queueing commands until it is over.
    disableOfflineQueue: true,
    commandOptions: { timeout: COMMAND_TIMEOUT_MS },
    socket: { connectTimeout: CONNECT_TIMEOUT_MS },
  });
  redisClient = client as RedisClient;
  client.on('error', (error) => {
    logger.error('Redis client error:', error);
  });

  // connect() keeps retrying for ever, so callers wait for a limited time only.
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('Redis connection timed out')), CONNECT_TIMEOUT_MS);
  });

  redisConnectionPromise = Promise.race([client.connect(), timeout])
    .then(() => client as RedisClient)
    .catch((error) => {
      client.destroy();
      redisClient = null;
      redisConnectionPromise = null;
      throw error;
    })
    .finally(() => clearTimeout(timer));

  return redisConnectionPromise;
};

export const closeRedisClient = async (): Promise<void> => {
  if (!redisClient) {
    return;
  }

  if (redisClient.isReady) {
    await redisClient.close();
  } else {
    redisClient.destroy();
  }
  redisClient = null;
  redisConnectionPromise = null;
};
