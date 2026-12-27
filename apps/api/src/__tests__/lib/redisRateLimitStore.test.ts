import type { Options } from 'express-rate-limit';
import { getRedisClient } from '../../lib/redis';
import { createRedisRateLimitStore, RedisRateLimitStore } from '../../lib/redisRateLimitStore';

jest.mock('../../lib/redis', () => ({
  ...jest.requireActual('../../lib/redis'),
  getRedisClient: jest.fn(),
}));

const client = {
  incr: jest.fn(),
  get: jest.fn(),
  pTTL: jest.fn(),
  pExpire: jest.fn(),
  decr: jest.fn(),
  del: jest.fn(),
};
const now = new Date('2026-01-01');
const store = new RedisRateLimitStore('login');

beforeEach(() => {
  jest.resetAllMocks();
  jest.useFakeTimers({ now });
  jest.replaceProperty(process, 'env', { ...process.env, NODE_ENV: 'test', REDIS_URL: 'redis://cache' });
  delete process.env.REDIS_RATE_LIMITS_IN_TEST;
  (getRedisClient as jest.Mock).mockResolvedValue(client);
  store.init({ windowMs: 1200 } as Options);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('sets the first rate-limit window and keeps the remaining TTL on subsequent attempts', async () => {
  client.incr.mockResolvedValueOnce(1).mockResolvedValueOnce(2);
  client.pTTL.mockResolvedValueOnce(-1).mockResolvedValueOnce(900);
  await expect(store.increment('account')).resolves.toEqual({ totalHits: 1, resetTime: new Date(+now + 1200) });
  await expect(store.increment('account')).resolves.toEqual({ totalHits: 2, resetTime: new Date(+now + 900) });
  expect(client.pExpire).toHaveBeenCalledTimes(1);
  expect(client.pExpire).toHaveBeenCalledWith('login:account', 1200);
});

it('repairs a counter whose expiration was never written', async () => {
  client.incr.mockResolvedValue(4);
  client.pTTL.mockResolvedValue(-1);
  await expect(store.increment('account')).resolves.toEqual({ totalHits: 4, resetTime: new Date(+now + 1200) });
  expect(client.pExpire).toHaveBeenCalledWith('login:account', 1200);
});

it('reads missing, valid and malformed counters without reporting a bogus reset time', async () => {
  client.get.mockResolvedValueOnce(null).mockResolvedValueOnce('3').mockResolvedValueOnce('bad');
  client.pTTL.mockResolvedValueOnce(-2).mockResolvedValueOnce(450).mockResolvedValueOnce(-1);
  await expect(store.get('account')).resolves.toBeUndefined();
  await expect(store.get('account')).resolves.toEqual({ totalHits: 3, resetTime: new Date(+now + 450) });
  await expect(store.get('account')).resolves.toEqual({ totalHits: 0, resetTime: undefined });
  expect(client.get).toHaveBeenCalledTimes(3);
  expect(client.get).toHaveBeenLastCalledWith('login:account');
});

it('releases the counter after its last hit and supports explicit resets', async () => {
  const signup = new RedisRateLimitStore('signup:');
  client.decr.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
  await signup.decrement('account');
  expect(client.del).not.toHaveBeenCalled();
  await signup.decrement('account');
  await signup.resetKey('another');
  expect(client.del.mock.calls).toEqual([['signup:account'], ['signup:another']]);
});

it.each([[new Error('connection lost'), 'connect'], ['command failed', 'command']])(
  'refuses a request when Redis fails during %s (%s)',
  async (error, stage) => {
    if (stage === 'connect') (getRedisClient as jest.Mock).mockRejectedValueOnce(error);
    else client.incr.mockRejectedValueOnce(error);

    await expect(store.increment('account')).rejects.toMatchObject({
      statusCode: 503,
      message: 'This service is temporarily unavailable. Please try again shortly.',
    });
    expect(client.pExpire).not.toHaveBeenCalled();
  },
);

it('requires shared rate limits in production and explicitly opts in during tests', () => {
  expect(createRedisRateLimitStore('login')).toBeUndefined();
  process.env.REDIS_RATE_LIMITS_IN_TEST = 'true';
  expect(createRedisRateLimitStore('login')).toMatchObject({ localKeys: false, prefix: 'login:' });

  delete process.env.REDIS_URL;
  process.env.NODE_ENV = 'development';
  expect(createRedisRateLimitStore('login')).toBeUndefined();
  process.env.NODE_ENV = 'production';
  expect(() => createRedisRateLimitStore('login')).toThrow('REDIS_URL must be configured');
});
