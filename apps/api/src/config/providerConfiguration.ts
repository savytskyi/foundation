import fs from 'fs';
import path from 'path';
import { logger } from '../lib/logger';

type Env = Record<string, string | undefined>;

/** Support email is optional and requires an explicit destination. */
export function getSupportNotificationDestination(env: Env = process.env): string | undefined {
  const destination = env.ADMIN_EMAIL?.trim();
  return env.MAILGUN_API_KEY?.trim() && env.MAILGUN_DOMAIN?.trim()
    && destination && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(destination) ? destination : undefined;
}

type Provider = {
  name: string;
  /** Any of these means that somebody wants the feature. Defaults of .env.example do not belong here. */
  wantedWhen: (env: Env) => boolean;
  /** Everything it needs. `A|B` means one of the two. */
  needs: string[];
};

const isSet = (env: Env, name: string) => name.split('|').some((option) => env[option]?.trim());
const anySet = (...names: string[]) => (env: Env) => names.some((name) => isSet(env, name));
const isOn = (value: string | undefined) => ['true', '1', 'yes', 'on'].includes(value?.trim().toLowerCase() ?? '');

const TURNSTILE_SECRET = 'TURNSTILE_SECRET_KEY|CLOUDFLARE_TURNSTILE_SECRET_KEY';
const APPLE_KEY = 'APPLE_SUBSCRIPTIONS_KEY_PATH|APPLE_SUBSCRIPTIONS_PRIVATE_KEY';
const APPLE_ROOT_CA = 'APPLE_ROOT_CA_PEM|APPLE_WEBHOOK_ROOT_CA_PEM';
const GOOGLE_ACCOUNT = 'GOOGLE_SERVICE_ACCOUNT_PATH|GOOGLE_SERVICE_ACCOUNT_JSON';

const PROVIDERS: Provider[] = [
  {
    name: 'Stripe payments',
    wantedWhen: anySet('STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'),
    needs: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'],
  },
  {
    name: 'App Store purchases',
    wantedWhen: anySet('APPLE_APP_BUNDLE_ID', 'APPLE_ISSUER_ID', 'APPLE_SUBSCRIPTIONS_KEY_ID', APPLE_KEY),
    needs: ['APPLE_APP_BUNDLE_ID', 'APPLE_ISSUER_ID', 'APPLE_SUBSCRIPTIONS_KEY_ID', APPLE_KEY, APPLE_ROOT_CA],
  },
  {
    name: 'Google Play purchases',
    wantedWhen: anySet('GOOGLE_PLAY_PACKAGE_NAME', 'GOOGLE_PUBSUB_SUBSCRIPTION_ID', GOOGLE_ACCOUNT),
    needs: ['GOOGLE_PLAY_PACKAGE_NAME', GOOGLE_ACCOUNT, 'GOOGLE_PUBSUB_SUBSCRIPTION_ID'],
  },
  {
    name: 'E-mail (Mailgun)',
    wantedWhen: anySet('MAILGUN_API_KEY', 'MAILGUN_DOMAIN'),
    needs: ['MAILGUN_API_KEY', 'MAILGUN_DOMAIN'],
  },
  {
    name: 'Phone sign-in (Twilio, Turnstile)',
    wantedWhen: anySet('TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_SERVICE_SID'),
    needs: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_SERVICE_SID', 'TURNSTILE_SITE_KEY', TURNSTILE_SECRET],
  },
  {
    name: 'Google sign-in',
    wantedWhen: anySet('GOOGLE_CLIENT_ID_WEB', 'GOOGLE_CLIENT_ID_IOS', 'GOOGLE_CLIENT_ID_ANDROID'),
    needs: [],
  },
  { name: 'Apple sign-in', wantedWhen: anySet('APPLE_APP_ID', 'APPLE_CLIENT_ID'), needs: [] },
  {
    name: 'Facebook sign-in',
    wantedWhen: anySet('FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'),
    needs: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'],
  },
  {
    name: 'Push notifications (Firebase)',
    wantedWhen: anySet('FIREBASE_CREDENTIALS_PATH', 'FIREBASE_STORAGE_BUCKET'),
    needs: ['FIREBASE_CREDENTIALS_PATH'],
  },
  {
    name: 'Real-time chat (PubNub)',
    wantedWhen: (env) => env.CHAT_PROVIDER?.trim().toLowerCase() === 'pubnub',
    needs: ['PUBNUB_PUBLISH_KEY', 'PUBNUB_SUBSCRIBE_KEY', 'PUBNUB_SECRET_KEY'],
  },
  {
    name: 'Calls (LiveKit)',
    wantedWhen: (env) => isOn(env.CALLS_ENABLED) || anySet('LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET')(env),
    needs: ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'],
  },
  {
    name: 'Calls on closed iPhones (APNs)',
    wantedWhen: anySet('APNS_VOIP_KEY_ID', 'APNS_VOIP_TEAM_ID', 'APNS_VOIP_P8_PATH|APNS_VOIP_PRIVATE_KEY'),
    needs: [
      'APNS_VOIP_KEY_ID', 'APNS_VOIP_TEAM_ID', 'APNS_VOIP_BUNDLE_ID|APNS_VOIP_TOPIC',
      'APNS_VOIP_P8_PATH|APNS_VOIP_PRIVATE_KEY',
    ],
  },
  { name: 'Analytics (PostHog)', wantedWhen: anySet('POSTHOG_API_KEY'), needs: [] },
  { name: 'Error reports (Sentry)', wantedWhen: anySet('SENTRY_DSN'), needs: [] },
];

const KEY_FILES = [
  'APPLE_SUBSCRIPTIONS_KEY_PATH', 'GOOGLE_SERVICE_ACCOUNT_PATH', 'FIREBASE_CREDENTIALS_PATH', 'APNS_VOIP_P8_PATH',
];

function findWrongModes(env: Env): string[] {
  const isProduction = env.NODE_ENV === 'production';
  const stripeKey = env.STRIPE_SECRET_KEY?.trim() ?? '';
  const appStore = env.APPLE_APP_STORE_SERVER_ENVIRONMENT?.trim().toLowerCase();
  const usesAppStore = isSet(env, 'APPLE_APP_BUNDLE_ID');
  const calls = env.LIVEKIT_URL?.trim();

  return [
    !isProduction && /^(sk|rk)_live_/.test(stripeKey)
      && 'STRIPE_SECRET_KEY is a live key outside production: purchases take real money',
    isProduction && /^(sk|rk)_test_/.test(stripeKey)
      && 'STRIPE_SECRET_KEY is a test key in production: purchases give access without payment',
    isProduction && usesAppStore && appStore === 'sandbox'
      && 'APPLE_APP_STORE_SERVER_ENVIRONMENT is sandbox in production: only free test purchases are accepted',
    appStore && !['production', 'sandbox', ...(isProduction ? [] : ['both'])].includes(appStore)
      && 'APPLE_APP_STORE_SERVER_ENVIRONMENT must be production or sandbox: all App Store purchases are refused',
    calls && !/^wss?:\/\//.test(calls) && 'LIVEKIT_URL must start with wss:// (or ws:// locally)',
    env.CHAT_PROVIDER?.trim() && !['simple', 'pubnub'].includes(env.CHAT_PROVIDER.trim().toLowerCase())
      && 'CHAT_PROVIDER must be simple or pubnub: simple is used',
  ].filter((problem): problem is string => Boolean(problem));
}

/** Settings that look like a mistake. The server starts anyway, without the feature. Never contains values. */
export function findProviderWarnings(env: Env = process.env): string[] {
  const incomplete = PROVIDERS.filter((provider) => provider.wantedWhen(env)).flatMap(({ name, needs }) => {
    const missing = needs.filter((setting) => !isSet(env, setting)).map((setting) => setting.replace('|', ' or '));
    return missing.length > 0 ? [`${name} is only partly configured. Missing: ${missing.join(', ')}`] : [];
  });
  const unreadable = KEY_FILES.filter((name) => {
    const file = env[name]?.trim();
    return file && !fs.existsSync(path.resolve(process.cwd(), file));
  }).map((name) => `${name} names a file that does not exist`);

  const support = anySet('MAILGUN_API_KEY', 'MAILGUN_DOMAIN', 'ADMIN_EMAIL')(env) && !getSupportNotificationDestination(env)
    ? ['Support notification delivery is off. Set Mailgun credentials and a valid ADMIN_EMAIL destination.'] : [];
  return [...incomplete, ...support, ...unreadable, ...findWrongModes(env)];
}

/** One line on what is off, so that nobody has to look for the reason, and one per likely mistake. */
export function logProviderConfiguration(env: Env = process.env): void {
  const off = PROVIDERS.filter((provider) => !provider.wantedWhen(env)).map((provider) => provider.name);
  if (off.length > 0) {
    logger.info(`Optional providers switched off: ${off.join(', ')}`);
  }
  for (const warning of findProviderWarnings(env)) {
    logger.warn(`Configuration: ${warning}`);
  }
}
