import { logger } from '../../lib/logger';
import { runWithRequestId } from '../../lib/requestContext';

describe('logger', () => {
  const originalEnv = { ...process.env };
  let lines: string[];

  beforeEach(() => {
    lines = [];
    process.env = { ...originalEnv, LOG_FORMAT: 'json' };
    for (const method of ['log', 'warn', 'error'] as const) {
      jest.spyOn(console, method).mockImplementation((line) => { lines.push(line); });
    }
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  const lastEntry = () => JSON.parse(lines[lines.length - 1]);

  it('writes one JSON object per line, with the ID of the request', async () => {
    await runWithRequestId('request-1', async () => {
      await Promise.resolve();
      logger.warn('Something odd', { count: 2 });
    });

    expect(lines).toHaveLength(1);
    expect(lastEntry()).toEqual({
      time: expect.any(String), level: 'warn', requestId: 'request-1', message: 'Something odd', details: { count: 2 },
    });
  });

  it('keeps requests that run at the same time apart', async () => {
    const work = (id: string) => runWithRequestId(id, async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      logger.info(id);
    });
    await Promise.all([work('first-id'), work('second-id')]);

    expect(lines.map((line) => JSON.parse(line)).map(({ requestId, message }) => [requestId, message]))
      .toEqual([['first-id', 'first-id'], ['second-id', 'second-id']]);
  });

  it('leaves the request of a failed HTTP call out: it holds the credentials', () => {
    const error = Object.assign(new Error('Request failed with status code 500'), {
      code: 'ERR_BAD_RESPONSE',
      config: { headers: { Authorization: 'Bearer very-secret' }, params: { access_token: 'app|very-secret' } },
      request: { path: '/?access_token=very-secret' },
    });
    logger.error('Provider failed:', error);

    expect(lines[0]).not.toContain('very-secret');
    expect(lastEntry().details).toMatchObject({ name: 'Error', code: 'ERR_BAD_RESPONSE', message: error.message });
  });

  it('redacts secrets in objects and one-time tokens in URLs', () => {
    logger.info('Sent https://app.example.com/verify?token=abc123', {
      password: 'p', nested: { refreshToken: 'r', apiKey: 'k', userId: 'u1' }, cause: new Error('x', { cause: { secret: 's' } }),
    });

    const entry = lastEntry();
    expect(entry.message).toBe('Sent https://app.example.com/verify?token=[redacted]');
    expect(entry.details).toMatchObject({
      password: '[Redacted]', nested: { refreshToken: '[Redacted]', apiKey: '[Redacted]', userId: 'u1' }, cause: { cause: { secret: '[Redacted]' } },
    });
  });

  it('survives values that JSON cannot write', () => {
    const loop: Record<string, unknown> = { big: 10n, photo: Buffer.from('abc'), at: new Date(NaN) };
    loop.self = loop;
    expect(() => logger.info('odd', loop, undefined)).not.toThrow();
    expect(lastEntry().details[0]).toMatchObject({ big: '10', photo: '[Buffer 3 bytes]', at: null });
  });

  it.each([
    ['production', undefined, true], ['development', undefined, false], ['production', 'text', false], ['development', 'json', true],
  ])('in %s with LOG_FORMAT=%s writes JSON: %s', (nodeEnv, format, isJson) => {
    process.env.NODE_ENV = nodeEnv;
    if (format) process.env.LOG_FORMAT = format; else delete process.env.LOG_FORMAT;
    logger.info('hello');
    expect(lines[0].startsWith('{')).toBe(isJson);
  });
});
