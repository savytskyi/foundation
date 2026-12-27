const mockSet = jest.fn();
jest.mock('../../lib/redis', () => ({
  isRedisConfigured: () => true,
  getRedisClient: async () => ({ set: mockSet }),
}));

import { AppleAuthService } from '../../services/appleAuthService';

/** The rest of the token check is covered by appleAuthService.test.ts. */
const claim = (service = new AppleAuthService()) =>
  (service as any).claimNonce('hashed-nonce', Date.now() + 60_000) as Promise<boolean>;

describe('Apple nonces with several servers', () => {
  beforeEach(() => {
    mockSet.mockReset();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('claims a nonce for all servers in one step, and only until the token expires', async () => {
    mockSet.mockResolvedValueOnce('OK').mockResolvedValueOnce(null);

    expect(await claim()).toBe(true);
    expect(await claim()).toBe(false);
    const [key, , options] = mockSet.mock.calls[0];
    expect([key, options.NX]).toEqual(['apple-nonce:hashed-nonce', true]);
    expect(options.PX).toBeLessThanOrEqual(60_000);
  });

  it('refuses to sign in without replay protection when Redis is down', async () => {
    mockSet.mockRejectedValue(new Error('offline'));
    await expect(claim()).rejects.toMatchObject({ statusCode: 503 });
  });
});
