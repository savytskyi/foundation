import { BadRequestError } from '../../lib/errors';
import { TEST_TURNSTILE_TOKEN, verifyTurnstileToken } from '../../services/turnstileService';

describe('turnstileService', () => {
  const originalTurnstileSecret = process.env.TURNSTILE_SECRET_KEY;
  const originalFetch = global.fetch;
  let fetchMock: jest.MockedFunction<typeof fetch>;

  beforeEach(() => {
    fetchMock = jest.fn() as jest.MockedFunction<typeof fetch>;
    global.fetch = fetchMock;
    process.env.TURNSTILE_SECRET_KEY = 'test-secret';
  });

  afterEach(() => {
    if (originalFetch === undefined) {
      delete (global as { fetch?: typeof fetch }).fetch;
    } else {
      global.fetch = originalFetch;
    }

    if (originalTurnstileSecret === undefined) {
      delete process.env.TURNSTILE_SECRET_KEY;
    } else {
      process.env.TURNSTILE_SECRET_KEY = originalTurnstileSecret;
    }
  });

  it('rejects missing tokens before calling Cloudflare', async () => {
    await expect(verifyTurnstileToken('')).rejects.toThrow(BadRequestError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts the test token without calling Cloudflare in tests', async () => {
    await expect(verifyTurnstileToken(TEST_TURNSTILE_TOKEN)).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('passes token and remote IP to Cloudflare verification', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true }),
    } as Response);

    await verifyTurnstileToken('real-token', '203.0.113.10');

    expect(fetchMock).toHaveBeenCalledWith(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      expect.objectContaining({ method: 'POST' }),
    );

    const requestBody = fetchMock.mock.calls[0][1]?.body as URLSearchParams;
    expect(requestBody.get('secret')).toBe('test-secret');
    expect(requestBody.get('response')).toBe('real-token');
    expect(requestBody.get('remoteip')).toBe('203.0.113.10');
  });

  it('rejects unsuccessful Cloudflare verification results', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ success: false }),
    } as Response);

    await expect(verifyTurnstileToken('bad-token')).rejects.toThrow(BadRequestError);
  });

  it.each([
    ['this server has no Turnstile key', () => { delete process.env.TURNSTILE_SECRET_KEY; }],
    ['Cloudflare has an outage', () => { fetchMock.mockResolvedValue({ ok: false, status: 502 } as Response); }],
  ])('answers 503, not a refusal, when %s', async (_case, arrange) => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    arrange();

    await expect(verifyTurnstileToken('real-token')).rejects.toMatchObject({ statusCode: 503 });
  });

  it('answers 503, not a refusal, when Cloudflare does not answer', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    fetchMock.mockRejectedValue(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));

    await expect(verifyTurnstileToken('real-token')).rejects.toMatchObject({ statusCode: 503 });
    expect(fetchMock.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
  });
});
