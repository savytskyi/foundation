import fs from 'fs';
import http2 from 'http2';
import { type AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import { generateKeyPairSync } from 'crypto';
import jwt from 'jsonwebtoken';

/**
 * Runs the real service against a local HTTP/2 server that answers like Apple.
 * Only the database is mocked.
 */
const mockUpdateMany = jest.fn();
jest.mock('../../lib/database', () => ({
  __esModule: true,
  default: { devicePushToken: { updateMany: mockUpdateMany } },
}));

const { privateKey, publicKey } = generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

type ReceivedRequest = { headers: http2.IncomingHttpHeaders; body: any };
type Answer = (stream: http2.ServerHttp2Stream, token: string) => void;

const refuse = (status: number, reason: string): Answer => (stream) => {
  stream.respond({ ':status': status });
  stream.end(JSON.stringify({ reason }));
};
const accept: Answer = (stream) => {
  stream.respond({ ':status': 200 });
  stream.end();
};

const originalEnv = { ...process.env };

describe('VoipPushService', () => {
  let server: http2.Http2Server;
  let origin: string;
  let received: ReceivedRequest[];
  let answers: Record<string, Answer>;
  let openSessions: Set<http2.ServerHttp2Session>;

  beforeEach(async () => {
    process.env = {
      ...originalEnv,
      APNS_VOIP_KEY_ID: 'key-id',
      APNS_VOIP_TEAM_ID: 'team-id',
      APNS_VOIP_TOPIC: 'com.example.app.voip',
      APNS_VOIP_PRIVATE_KEY: privateKey,
    };
    delete process.env.APNS_VOIP_P8_PATH;
    delete process.env.APNS_VOIP_BUNDLE_ID;
    delete process.env.APNS_VOIP_PRODUCTION;

    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockUpdateMany.mockReset().mockResolvedValue({ count: 1 });

    received = [];
    answers = {};
    openSessions = new Set();
    server = http2.createServer();
    server.on('session', (session) => {
      openSessions.add(session);
      session.on('close', () => openSessions.delete(session));
      session.on('error', () => undefined);
    });
    server.on('stream', (stream, headers) => {
      let body = '';
      stream.on('error', () => undefined);
      stream.on('data', (chunk) => { body += chunk; });
      stream.on('end', () => {
        received.push({ headers, body: JSON.parse(body) });
        const token = decodeURIComponent(String(headers[':path']).split('/').pop()!);
        (answers[token] ?? accept)(stream, token);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    process.env = { ...originalEnv };
    openSessions.forEach((session) => session.destroy());
    await new Promise((resolve) => server.close(resolve));
  });

  /** A fresh module, because the provider token is cached in it. */
  const loadService = async () => {
    jest.resetModules();
    return (await import('../../services/voipPushService')).VoipPushService;
  };
  const send = async (tokens: string[], payload: Record<string, any> = { id: 'call-1' }) => {
    const VoipPushService = await loadService();
    return new VoipPushService(origin).sendVoipNotification(payload, tokens);
  };

  describe('configuration', () => {
    it.each(['APNS_VOIP_KEY_ID', 'APNS_VOIP_TEAM_ID', 'APNS_VOIP_TOPIC', 'APNS_VOIP_PRIVATE_KEY'])(
      'refuses to send without %s',
      async (name) => {
        delete process.env[name];

        expect(await send(['token-1'])).toEqual({ success: false, message: 'APNS VoIP not configured' });
        expect(received).toHaveLength(0);
      },
    );

    it.each(['missing-file.p8', '   '])('refuses to send with the unusable key path "%s"', async (keyPath) => {
      delete process.env.APNS_VOIP_PRIVATE_KEY;
      process.env.APNS_VOIP_P8_PATH = keyPath;

      expect(await send(['token-1'])).toEqual({ success: false, message: 'APNS VoIP not configured' });
    });

    it('returns failure when no tokens are provided', async () => {
      expect(await send([])).toEqual({ success: false, message: 'No APNS tokens provided' });
    });

    it('returns failure instead of throwing when the key is not a private key', async () => {
      process.env.APNS_VOIP_PRIVATE_KEY = 'not-a-key';

      expect(await send(['token-1'])).toEqual({ success: false, message: expect.any(String) });
      expect(received).toHaveLength(0);
    });

    it('reads the key from an absolute or a relative file path', async () => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'voip-key-'));
      const keyPath = path.join(directory, 'key.p8');
      fs.writeFileSync(keyPath, privateKey);
      delete process.env.APNS_VOIP_PRIVATE_KEY;

      try {
        for (const configured of [keyPath, path.relative(process.cwd(), keyPath)]) {
          process.env.APNS_VOIP_P8_PATH = configured;
          expect(await send(['token-1'])).toMatchObject({ success: true, successCount: 1 });
        }
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    });

    it('accepts an inline key with escaped line breaks', async () => {
      process.env.APNS_VOIP_PRIVATE_KEY = privateKey.replace(/\n/g, '\\n');

      expect(await send(['token-1'])).toMatchObject({ success: true, successCount: 1 });
    });

    it.each([
      ['production', undefined, 'https://api.push.apple.com'],
      ['development', undefined, 'https://api.sandbox.push.apple.com'],
      [undefined, undefined, 'https://api.sandbox.push.apple.com'],
      ['production', 'false', 'https://api.sandbox.push.apple.com'],
      ['development', 'true', 'https://api.push.apple.com'],
    ])('with NODE_ENV=%s and APNS_VOIP_PRODUCTION=%s connects to %s', async (nodeEnv, production, expected) => {
      if (nodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = nodeEnv;
      if (production !== undefined) process.env.APNS_VOIP_PRODUCTION = production;
      const realConnect = http2.connect;
      const connect = jest.spyOn(http2, 'connect').mockImplementation((() => realConnect(origin)) as any);

      const VoipPushService = await loadService();
      const result = await new VoipPushService().sendVoipNotification({ id: 'call-1' }, ['token-1']);

      expect(result).toMatchObject({ success: true, successCount: 1 });
      expect(connect).toHaveBeenCalledWith(expected);
    });
  });

  describe('request', () => {
    it('sends what Apple requires for a VoIP push', async () => {
      const before = Math.floor(Date.now() / 1000);

      await send(['a1b2c3'], { id: 'call-1', extra: { callId: 'call-1' } });

      expect(received).toHaveLength(1);
      const [{ headers, body }] = received;
      expect(headers).toMatchObject({
        ':method': 'POST',
        ':path': '/3/device/a1b2c3',
        'apns-topic': 'com.example.app.voip',
        'apns-push-type': 'voip',
        'apns-priority': '10',
      });
      const expiration = Number(headers['apns-expiration']);
      expect(expiration).toBeGreaterThan(before);
      expect(expiration).toBeLessThanOrEqual(before + 60);
      expect(body).toEqual({ id: 'call-1', extra: { callId: 'call-1' }, aps: { 'content-available': 1 } });
    });

    it('signs the provider token with ES256, the key ID, the team ID and the issue time', async () => {
      await send(['token-1']);

      const authorization = String(received[0].headers.authorization);
      expect(authorization).toMatch(/^bearer /);
      const { header, payload } = jwt.verify(authorization.slice('bearer '.length), publicKey, {
        algorithms: ['ES256'],
        complete: true,
      }) as jwt.Jwt;
      expect(header).toMatchObject({ alg: 'ES256', kid: 'key-id' });
      expect(payload).toEqual({ iss: 'team-id', iat: expect.any(Number) });
    });

    it('derives the topic from the bundle ID when none is configured', async () => {
      delete process.env.APNS_VOIP_TOPIC;
      process.env.APNS_VOIP_BUNDLE_ID = 'com.example.app';

      await send(['token-1']);

      expect(received[0].headers['apns-topic']).toBe('com.example.app.voip');
    });

    it('reuses the provider token, and renews it before it is an hour old', async () => {
      const VoipPushService = await loadService();
      const start = Date.now();
      const clock = jest.spyOn(Date, 'now');
      for (const minutes of [0, 19, 59]) {
        clock.mockReturnValue(start + minutes * 60_000);
        await new VoipPushService(origin).sendVoipNotification({}, ['token-1']);
      }

      const [first, second, third] = received.map(({ headers }) => headers.authorization);
      expect(second).toBe(first);
      expect(third).not.toBe(first);
    });

    it('closes the connection after sending', async () => {
      await send(['token-1', 'token-2']);
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(openSessions.size).toBe(0);
    });
  });

  describe('answers', () => {
    it('deactivates only the tokens that Apple reports as dead', async () => {
      answers = {
        unregistered: refuse(410, 'Unregistered'),
        malformed: refuse(400, 'BadDeviceToken'),
        payload: refuse(400, 'PayloadEmpty'),
        credentials: refuse(403, 'InvalidProviderToken'),
        busy: refuse(429, 'TooManyRequests'),
        outage: refuse(503, 'ServiceUnavailable'),
      };

      const result = await send(['alive', ...Object.keys(answers)]);

      expect(result).toEqual({ success: true, successCount: 1, failureCount: 6 });
      expect(mockUpdateMany).toHaveBeenCalledTimes(1);
      expect(mockUpdateMany).toHaveBeenCalledWith({
        where: { token: { in: ['unregistered', 'malformed'] }, pushType: 'APNS_VOIP' },
        data: { isActive: false },
      });
    });

    it('delivers to every device and deactivates nothing when all succeed', async () => {
      const tokens = Array.from({ length: 25 }, (_, index) => `token-${index}`);

      expect(await send(tokens)).toEqual({ success: true, successCount: 25, failureCount: 0 });
      expect(received).toHaveLength(25);
      expect(mockUpdateMany).not.toHaveBeenCalled();
    });

    it('counts a stream that Apple resets as a failure, without affecting the others', async () => {
      answers = { reset: (stream) => stream.close(http2.constants.NGHTTP2_REFUSED_STREAM) };

      expect(await send(['reset', 'alive'])).toEqual({ success: true, successCount: 1, failureCount: 1 });
      expect(mockUpdateMany).not.toHaveBeenCalled();
    });

    it('survives an answer that is not JSON', async () => {
      answers = { odd: (stream) => { stream.respond({ ':status': 502 }); stream.end('<html>'); } };

      expect(await send(['odd'])).toEqual({ success: true, successCount: 0, failureCount: 1 });
      expect(mockUpdateMany).not.toHaveBeenCalled();
    });

    it('survives a connection that breaks before the answer', async () => {
      answers = { broken: (stream) => stream.session?.destroy() };

      expect(await send(['broken'])).toMatchObject({ failureCount: 1, successCount: 0 });
      expect(mockUpdateMany).not.toHaveBeenCalled();
    });

    it('survives a server that cannot be reached', async () => {
      const VoipPushService = await loadService();

      // Port 1 on this machine refuses connections.
      const result = await new VoipPushService('http://127.0.0.1:1').sendVoipNotification({}, ['a', 'b']);

      expect(result).toMatchObject({ failureCount: 2, successCount: 0 });
      expect(mockUpdateMany).not.toHaveBeenCalled();
    });

    it('gives up on a server that never answers', async () => {
      answers = { silent: () => undefined };
      const startedAt = Date.now();

      expect(await send(['silent', 'alive'])).toEqual({ success: true, successCount: 1, failureCount: 1 });
      expect(Date.now() - startedAt).toBeLessThan(15_000);
      expect(mockUpdateMany).not.toHaveBeenCalled();
    });

    it('returns failure when the dead tokens cannot be saved', async () => {
      answers = { unregistered: refuse(410, 'Unregistered') };
      mockUpdateMany.mockRejectedValue(new Error('database down'));

      expect(await send(['unregistered'])).toEqual({ success: false, message: 'database down' });
    });
  });
});
