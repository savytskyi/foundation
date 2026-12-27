import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { findProviderWarnings, logProviderConfiguration } from '../../config/providerConfiguration';

const existingFile = path.resolve(__dirname, '../fixtures/service-account.json');

describe('provider configuration', () => {
  it('has nothing to say about the example settings', () => {
    const example = dotenv.parse(fs.readFileSync(path.resolve(__dirname, '../../../.env.example')));
    expect(findProviderWarnings(example)).toEqual([]);
  });

  it.each([
    ['Mailgun without a domain', { MAILGUN_API_KEY: 'k', ADMIN_EMAIL: 'a@b.test' }, 'Missing: MAILGUN_DOMAIN'],
    ['Twilio without Turnstile', { TWILIO_ACCOUNT_SID: 'a', TWILIO_AUTH_TOKEN: 'b', TWILIO_SERVICE_SID: 'c' },
      'Missing: TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY or CLOUDFLARE_TURNSTILE_SECRET_KEY'],
    ['PubNub chat without keys', { CHAT_PROVIDER: 'pubnub' }, 'Real-time chat (PubNub) is only partly configured'],
    ['calls without LiveKit', { CALLS_ENABLED: 'true' }, 'Missing: LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET'],
    ['a LiveKit address of the wrong kind', { LIVEKIT_URL: 'https://x.test', LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's' },
      'LIVEKIT_URL must start with wss://'],
    ['a storage bucket without credentials', { FIREBASE_STORAGE_BUCKET: 'b' }, 'Missing: FIREBASE_CREDENTIALS_PATH'],
    ['a key file that is not there', { FIREBASE_CREDENTIALS_PATH: '/nowhere/key.json' }, 'names a file that does not exist'],
    ['a live Stripe key during development', { NODE_ENV: 'development', STRIPE_SECRET_KEY: 'sk_live_x', STRIPE_WEBHOOK_SECRET: 'w' },
      'real money'],
    ['a test Stripe key in production', { NODE_ENV: 'production', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'w' },
      'without payment'],
    ['an unknown App Store environment', { APPLE_APP_STORE_SERVER_ENVIRONMENT: 'live' }, 'must be production or sandbox'],
    ['an unknown chat provider', { CHAT_PROVIDER: 'pubsub' }, 'CHAT_PROVIDER must be simple or pubnub'],
  ])('warns about %s', (_case, env, message) => {
    expect(findProviderWarnings(env)).toContainEqual(expect.stringContaining(message));
  });

  it('accepts either way to give a key', () => {
    const play = { GOOGLE_PLAY_PACKAGE_NAME: 'p', GOOGLE_PUBSUB_SUBSCRIPTION_ID: 's' };
    expect(findProviderWarnings({ ...play, GOOGLE_SERVICE_ACCOUNT_JSON: '{}' })).toEqual([]);
    expect(findProviderWarnings({ ...play, GOOGLE_SERVICE_ACCOUNT_PATH: existingFile })).toEqual([]);
  });

  it('never writes a value to the log', () => {
    const lines: unknown[] = [];
    const log = jest.spyOn(console, 'log').mockImplementation((...args) => { lines.push(args); });
    const warn = jest.spyOn(console, 'warn').mockImplementation((...args) => { lines.push(args); });

    logProviderConfiguration({ NODE_ENV: 'development', STRIPE_SECRET_KEY: 'sk_live_private', FIREBASE_CREDENTIALS_PATH: '/private/key' });

    expect(lines).toHaveLength(4);
    expect(JSON.stringify(lines)).toContain('Optional providers switched off: App Store purchases');
    expect(JSON.stringify(lines)).not.toMatch(/sk_live_private|\/private\/key/);
    log.mockRestore();
    warn.mockRestore();
  });
});
