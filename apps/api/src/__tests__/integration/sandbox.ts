/**
 * `npm run sandbox`: the real API with its own throw-away database and simulated
 * Stripe, SMS and e-mail, for trying a client against it. Every start begins
 * from the same data. Nothing here is part of the production build.
 */
import { connectToTestServer, getWorkerDatabase, migrate, recreateDatabase } from './testDatabase';

// Set before ./env runs. `import` would run it first, against the database of a Jest worker.
process.env.TEST_VERBOSE = '1';
process.env.JEST_WORKER_ID = 'sandbox';
// CORS accepts exactly these two origins. ./env replaces FRONTEND_URL, so keep what was asked for.
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5174';
const ADMIN_FRONTEND_URL = process.env.ADMIN_FRONTEND_URL || 'http://localhost:5173';
const PORT = Number(process.env.PORT) || 3000;
require('./env');

const PASSWORD = 'sandbox-password';

async function createDatabase(): Promise<void> {
  const name = getWorkerDatabase('sandbox');
  const admin = await connectToTestServer();
  await recreateDatabase(admin, name).finally(() => admin.end());
  migrate(name);
}

function simulateProviders(): void {
  const fakeStripe = require('./fakeStripe');
  require.cache[require.resolve('stripe')]!.exports = Object.assign(fakeStripe.default, { default: fakeStripe.default });
  fakeStripe.state.pms.set('pm_sandbox', 'cus_sandbox');

  const { TwilioService } = require('../../services/twilioService');
  TwilioService.prototype.sendVerificationCode = async () =>
    ({ success: true, message: 'sent', expiresAt: new Date(Date.now() + 600_000).toISOString() });
  TwilioService.prototype.verifyCode = async (_phone: string, code: string) =>
    ({ success: code === '123456', message: code === '123456' ? 'ok' : 'Invalid verification code' });

  const { EmailService } = require('../../services/emailService');
  EmailService.prototype.sendEmail = async (mail: { to: string; subject: string; text?: string }) =>
    console.log(`\n--- e-mail to ${mail.to}: ${mail.subject}\n${mail.text ?? ''}\n---`);
}

async function main(): Promise<void> {
  // Links in e-mails to the API itself start with BACKEND_URL.
  Object.assign(process.env, { FRONTEND_URL, ADMIN_FRONTEND_URL, BACKEND_URL: `http://localhost:${PORT}` });
  await createDatabase();
  simulateProviders();

  const { makeAdmin, makeUser, prisma, reset, TOTP_SECRET } = require('./helpers');
  const { seedFAQs } = require('../../scripts/seedFAQs');
  await reset();
  await seedFAQs();
  const customer = await makeUser({ name: 'Customer', email: 'customer@example.com', stripeCustomerId: 'cus_sandbox' }, PASSWORD);
  await prisma.paymentMethod.create({
    data: { userId: customer.id, type: 'CARD', stripePaymentMethodId: 'pm_sandbox', isDefault: true, last4: '4242', brand: 'visa' },
  });
  await makeAdmin('SUPER_ADMIN', { name: 'Admin', email: 'admin@example.com' }, PASSWORD);
  await makeAdmin('SUPPORT', { name: 'Support', email: 'support@example.com' }, PASSWORD);

  if (process.env.SANDBOX_LIVEKIT_URL) {
    Object.assign(process.env, {
      LIVEKIT_URL: process.env.SANDBOX_LIVEKIT_URL,
      LIVEKIT_API_KEY: 'devkey',
      LIVEKIT_API_SECRET: 'secret',
    });
  }
  const { CallTimeoutService } = require('../../services/callTimeoutService');
  const timeoutService = new CallTimeoutService();
  const { createApp } = require('../../index');
  const { TEST_TURNSTILE_TOKEN } = require('../../services/turnstileService');
  const server = createApp().listen(PORT, '127.0.0.1', () => {
    timeoutService.start();
    console.log(`
Sandbox API: http://localhost:${PORT}   (simulated: Stripe, SMS, e-mail; Apple signatures are not checked)
  Customer   customer@example.com / ${PASSWORD}   saved card: pm_sandbox
  Admins     admin@example.com (SUPER_ADMIN), support@example.com (SUPPORT) / ${PASSWORD}
  TOTP       ${TOTP_SECRET}
  SMS code   123456        Turnstile token: ${TEST_TURNSTILE_TOKEN}
`);
  });
  server.once('close', () => timeoutService.stop());
}

main().catch((error) => {
  console.error('Sandbox failed:', error);
  process.exit(1);
});
