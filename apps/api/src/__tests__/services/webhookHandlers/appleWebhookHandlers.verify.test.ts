import jwt from 'jsonwebtoken';
import { AppleSignedDataVerifier } from '../../../services/apple/appleSignedDataVerifier';

/**
 * When signature checks may be left out, and what happens without configuration.
 * The checks themselves (chain, revocation, app, environment) are covered with
 * Apple's library in integration/appleSignature.integration.test.ts.
 */
const originalEnv = { ...process.env };
const unsigned = jwt.sign({ environment: 'Sandbox', transactionId: '1' }, 'not-apple');
const verify = (kind: 'notification' | 'transaction' | 'renewalInfo' = 'transaction') =>
  new AppleSignedDataVerifier().verifyAndDecode(unsigned, kind);

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  Object.assign(process.env, { NODE_ENV: 'development', APPLE_APP_BUNDLE_ID: 'com.example.app', APPLE_APP_STORE_SERVER_ENVIRONMENT: 'sandbox' });
  for (const name of ['APPLE_SIGNED_DATA_SKIP_VERIFY', 'APPLE_WEBHOOK_SKIP_VERIFY', 'APPLE_ROOT_CA_PEM', 'APPLE_WEBHOOK_ROOT_CA_PEM', 'APPLE_APP_STORE_APP_ID']) delete process.env[name];
});
afterEach(() => {
  jest.restoreAllMocks();
  process.env = { ...originalEnv };
});

const kinds = ['notification', 'transaction', 'renewalInfo'] as const;

it.each(kinds)('refuses an unsigned %s in development unless the check is switched off', async (kind) => {
  expect(await verify(kind)).toBeNull();
  process.env.APPLE_SIGNED_DATA_SKIP_VERIFY = 'true';
  expect(await verify(kind)).toMatchObject({ transactionId: '1' });
});

it('limits APPLE_WEBHOOK_SKIP_VERIFY to notifications', async () => {
  process.env.APPLE_WEBHOOK_SKIP_VERIFY = 'true';
  expect(await verify('notification')).toMatchObject({ transactionId: '1' });
  expect(await verify('transaction')).toBeNull();
  expect(await verify('renewalInfo')).toBeNull();
});

it.each(['production', 'staging'])('never leaves the check out with NODE_ENV=%s', async (environment) => {
  Object.assign(process.env, { NODE_ENV: environment, APPLE_SIGNED_DATA_SKIP_VERIFY: 'true', APPLE_WEBHOOK_SKIP_VERIFY: 'true' });
  for (const kind of kinds) expect(await verify(kind)).toBeNull();
});

it('refuses everything while the Apple root certificate or the bundle ID is not configured', async () => {
  expect(await verify()).toBeNull();
  expect(console.error).toHaveBeenLastCalledWith(expect.stringContaining('APPLE_ROOT_CA_PEM'));
  delete process.env.APPLE_APP_BUNDLE_ID;
  expect(await verify()).toBeNull();
  expect(console.error).toHaveBeenLastCalledWith(expect.stringContaining('APPLE_APP_BUNDLE_ID'));
});
