import { logger } from '../lib/logger';
import fs from 'fs';
import http2 from 'http2';
import path from 'path';
import jwt from 'jsonwebtoken';
import prisma from '../lib/database';

const APNS_PRODUCTION_ORIGIN = 'https://api.push.apple.com';
const APNS_SANDBOX_ORIGIN = 'https://api.sandbox.push.apple.com';
const REQUEST_TIMEOUT_MS = 10_000;
const NOTIFICATION_LIFETIME_S = 45;
// Apple refuses tokens older than an hour and throttles renewals under 20 minutes.
const AUTH_TOKEN_LIFETIME_MS = 45 * 60 * 1000;

type ApnsConfig = {
  keyId: string;
  teamId: string;
  topic: string;
  privateKey: string;
  origin: string;
};

type ApnsResult = { status: number; reason?: string };

const parseBool = (value: string | undefined, defaultValue: boolean) => {
  if (value === undefined) return defaultValue;
  return ['true', '1', 'yes', 'on'].includes(value.toLowerCase());
};

const resolvePrivateKey = (): string | null => {
  const inlineKey = process.env.APNS_VOIP_PRIVATE_KEY?.trim();
  if (inlineKey) {
    return inlineKey.replace(/\\n/g, '\n');
  }

  const keyPath = process.env.APNS_VOIP_P8_PATH?.trim();
  if (!keyPath) {
    return null;
  }

  try {
    return fs.readFileSync(path.resolve(process.cwd(), keyPath), 'utf8');
  } catch (error) {
    logger.warn('Failed to read APNS VoIP key file:', (error as Error).message);
    return null;
  }
};

const loadConfig = (): ApnsConfig | null => {
  const keyId = process.env.APNS_VOIP_KEY_ID;
  const teamId = process.env.APNS_VOIP_TEAM_ID;
  const bundleId = process.env.APNS_VOIP_BUNDLE_ID;
  const topic = process.env.APNS_VOIP_TOPIC || (bundleId ? `${bundleId}.voip` : '');
  if (!keyId || !teamId || !topic) {
    return null;
  }

  const privateKey = resolvePrivateKey();
  if (!privateKey) {
    return null;
  }

  const isProduction = parseBool(
    process.env.APNS_VOIP_PRODUCTION,
    process.env.NODE_ENV === 'production',
  );
  return {
    keyId,
    teamId,
    topic,
    privateKey,
    origin: isProduction ? APNS_PRODUCTION_ORIGIN : APNS_SANDBOX_ORIGIN,
  };
};

let cachedAuthToken: { value: string; createdAt: number } | null = null;

const getAuthToken = (config: ApnsConfig): string => {
  if (!cachedAuthToken || Date.now() - cachedAuthToken.createdAt > AUTH_TOKEN_LIFETIME_MS) {
    cachedAuthToken = {
      value: jwt.sign({}, config.privateKey, {
        algorithm: 'ES256',
        issuer: config.teamId,
        keyid: config.keyId,
      }),
      createdAt: Date.now(),
    };
  }

  return cachedAuthToken.value;
};

const isDeadToken = ({ status, reason }: ApnsResult) =>
  status === 410 || reason === 'Unregistered' || reason === 'BadDeviceToken';

const parseReason = (body: string): string | undefined => {
  try {
    return JSON.parse(body).reason;
  } catch {
    return undefined;
  }
};

const sendOne = (
  session: http2.ClientHttp2Session,
  headers: http2.OutgoingHttpHeaders,
  body: string,
  deviceToken: string,
): Promise<ApnsResult> =>
  new Promise((resolve, reject) => {
    const request = session.request({
      ':method': 'POST',
      ':path': `/3/device/${encodeURIComponent(deviceToken)}`,
      ...headers,
    });
    let status = 0;
    let responseBody = '';

    request.setEncoding('utf8');
    request.setTimeout(REQUEST_TIMEOUT_MS, () => {
      request.destroy(new Error('APNS request timed out'));
    });
    request.on('response', (responseHeaders) => {
      status = Number(responseHeaders[':status']);
    });
    request.on('data', (chunk) => {
      responseBody += chunk;
    });
    request.on('error', reject);
    // A stream closed without a response (GOAWAY, reset) is a failure as well.
    request.on('close', () => {
      if (status) {
        resolve({ status, reason: parseReason(responseBody) });
      } else {
        reject(new Error('APNS closed the connection'));
      }
    });
    request.end(body);
  });

export class VoipPushService {
  constructor(private readonly originOverride?: string) {}

  async sendVoipNotification(payload: Record<string, any>, tokens: string[], expiration?: number) {
    const config = loadConfig();
    if (!config) {
      return { success: false, message: 'APNS VoIP not configured' };
    }

    if (!tokens.length) {
      return { success: false, message: 'No APNS tokens provided' };
    }

    let session: http2.ClientHttp2Session | undefined;
    try {
      const headers = {
        authorization: `bearer ${getAuthToken(config)}`,
        'apns-topic': config.topic,
        'apns-push-type': 'voip',
        'apns-priority': '10',
        'apns-expiration': String(expiration ?? Math.floor(Date.now() / 1000) + NOTIFICATION_LIFETIME_S),
        'content-type': 'application/json',
      };
      const body = JSON.stringify({ ...payload, aps: { 'content-available': 1 } });

      const openSession = http2.connect(this.originOverride ?? config.origin);
      session = openSession;
      // Without a listener a connection error would crash the process. The
      // requests on this session fail with the same error and are counted below.
      openSession.on('error', () => undefined);
      const results = await Promise.allSettled(
        tokens.map((token) => sendOne(openSession, headers, body, token)),
      );

      const deadTokens: string[] = [];
      let successCount = 0;
      results.forEach((result, index) => {
        if (result.status === 'rejected') {
          logger.warn(`APNS VoIP push failed: ${result.reason.message}`);
        } else if (result.value.status === 200) {
          successCount += 1;
        } else {
          logger.warn(`APNS VoIP push refused: ${result.value.status} ${result.value.reason}`);
          if (isDeadToken(result.value)) {
            deadTokens.push(tokens[index]);
          }
        }
      });

      if (deadTokens.length > 0) {
        await prisma.devicePushToken.updateMany({
          where: { token: { in: deadTokens }, pushType: 'APNS_VOIP' },
          data: { isActive: false },
        });
      }

      return {
        success: true,
        successCount,
        failureCount: tokens.length - successCount,
      };
    } catch (error) {
      logger.warn('APNS VoIP push failed:', (error as Error).message);
      return { success: false, message: (error as Error).message };
    } finally {
      session?.close();
    }
  }
}
