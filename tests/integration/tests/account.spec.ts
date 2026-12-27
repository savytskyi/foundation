import { randomInt } from 'node:crypto';
import { control, expect, PASSWORD, signIn, signUp, test, urls, type Account } from '../lib/fixtures';

type Mail = { subject: string; text: string };
const uniqueEmail = (name: string) => `${name}-${Date.now().toString(36)}${randomInt(1e6)}@example.com`;
const linkIn = async (to: string, pattern: RegExp) => {
  await expect.poll(async () => (await control<Mail[]>('emails', { to })).some(({ text }) => pattern.test(text))).toBe(true);
  return (await control<Mail[]>('emails', { to })).map(({ text }) => pattern.exec(text)?.[0]).filter(Boolean).at(-1)!;
};

test('register, verify the address, log out, log in again', async ({ page, context }) => {
  await page.goto(`${urls.web}/signup`);
  const account = await signUp(page);
  await expect(page).toHaveURL(`${urls.web}/dashboard`);
  await expect(page.getByText('Email not verified')).toBeVisible();

  const link = await linkIn(account.email, /http\S+verify-email\?token=\S+/);
  const mail = await context.newPage();
  await mail.goto(link);
  await mail.close();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hello, Ada Visitor' })).toBeVisible();
  await expect(page.getByText('Email not verified')).toHaveCount(0);

  // The session is a cookie that no script can read, and its token is nowhere else.
  const refreshUrl = `${urls.api}/api/auth/refresh`;
  const [cookie] = await context.cookies(refreshUrl);
  expect(cookie).toMatchObject({ name: 'web_refresh_token', httpOnly: true, path: '/api/auth' });
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]))).not.toContain('eyJ');
  const { user } = await page.evaluate(() => JSON.parse(localStorage.getItem('template-react-app.session')!));
  const loggedOut = page.waitForResponse('**/api/auth/logout');
  await page.getByRole('complementary').getByRole('button', { name: 'Logout' }).click();
  await expect(page).toHaveURL(`${urls.web}/login`);
  await loggedOut;
  expect(await context.cookies(refreshUrl)).toEqual([]);
  const stolen = { 'Content-Type': 'application/json', 'X-Session-Transport': 'cookie', Cookie: `web_refresh_token=${cookie.value}` };
  expect((await fetch(refreshUrl, { method: 'POST', headers: stolen, body: JSON.stringify({ userId: user.id }) })).status).toBe(401);
  await signIn(page, account);
});

test('a forgotten password is replaced, and sessions with the old one end', async ({ page, browser, address, api }) => {
  const account = await control<Account>('customer');
  await signIn(page, account);

  // Another browser: the page is for people who are not signed in.
  const elsewhere = await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-For': address } });
  const other = await elsewhere.newPage();
  await other.goto(`${urls.web}/auth/forgot-password`);
  await other.getByLabel('Email address').fill(account.email.toUpperCase());
  await other.getByRole('button', { name: 'Send reset link' }).click();
  await expect(other.getByText(/a reset link has been sent/)).toBeVisible();
  const link = await linkIn(account.email, /http\S+reset-password\/\S+/);
  expect(link.startsWith(urls.web)).toBe(true);
  await other.goto(link);
  await other.getByLabel('New password').fill('another-password');
  await other.getByLabel('Confirm password').fill('another-password');
  await other.getByRole('button', { name: 'Reset password' }).click();
  await expect(other.getByText(/has been reset/)).toBeVisible();
  await elsewhere.close();

  await page.goto(`${urls.web}/billing`);
  await expect(page).toHaveURL(`${urls.web}/login`);
  expect((await api.tryLogin(account)).status).toBe(401);
  await signIn(page, { email: account.email, password: 'another-password' }, '/billing');
});

test('phone sign-in', async ({ page }) => {
  await page.goto(`${urls.web}/login`);
  await page.getByRole('button', { name: 'Phone' }).click();
  await page.getByLabel('Phone number').fill(`+1 415 555 ${randomInt(1000, 9999)}`);
  await page.waitForTimeout(100); // The human check answers by itself.
  await page.getByRole('button', { name: 'Send verification code' }).click();
  await page.getByLabel('Verification code').fill('000000');
  await page.getByRole('button', { name: 'Verify code' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Verification code').fill('123456');
  await page.getByRole('button', { name: 'Verify code' }).click();
  await expect(page).toHaveURL(`${urls.web}/dashboard`);
});

for (const provider of ['Google', 'Apple']) {
  test(`${provider} sign-in creates an account once`, async ({ page }) => {
    const email = uniqueEmail(provider.toLowerCase());
    await page.addInitScript((value) => { (window as unknown as { __socialEmail: string }).__socialEmail = value; }, email);
    const ids: string[] = [];
    for (let round = 0; round < 2; round += 1) {
      await page.goto(`${urls.web}/login`);
      await page.getByRole('button', { name: `Continue with ${provider}` }).click();
      await expect(page).toHaveURL(`${urls.web}/dashboard`);
      ids.push(await page.evaluate(() => JSON.parse(localStorage.getItem('template-react-app.session')!).user.id));
      await page.getByRole('complementary').getByRole('button', { name: 'Logout' }).click();
      await expect(page).toHaveURL(`${urls.web}/login`);
    }
    expect(ids[0]).toBe(ids[1]);
  });
}

test('somebody who registered a stranger\'s address loses it when the owner signs in', async ({ api }) => {
  const email = uniqueEmail('victim');
  const attacker = await api.send('POST', '/api/auth/register', null, { name: 'Attacker', email, password: PASSWORD });
  const owner = await api.send('POST', '/api/auth/google', null, { authToken: `google|${email}` });
  expect(owner.status).toBe(200);
  expect((await api.send('GET', '/api/users/me', attacker.body.access)).status).toBe(401);
  expect((await api.send('POST', '/api/auth/login', null, { email, password: PASSWORD })).status).toBe(401);
});

test('changing the e-mail address needs the password and the new mailbox', async ({ api }) => {
  const account = await control<Account>('customer');
  const { access } = await api.login(account);
  const newEmail = uniqueEmail('new');
  const ask = (password?: string) => api.send('POST', '/api/settings/email/request-update', access, { newEmail, password });
  expect((await ask()).body.code).toBe('PASSWORD_REQUIRED');
  expect((await ask('wrong-password')).body.code).toBe('INVALID_PASSWORD');
  expect((await ask(account.password)).status).toBe(200);
  expect(await control<Mail[]>('emails', { to: account.email })).toHaveLength(1);

  const link = await linkIn(newEmail, /http\S+verify-update\?token=\S+/);
  expect((await fetch(link)).status).toBe(200);
  await api.login({ email: newEmail, password: account.password });
});

test('deleting the account stops Stripe billing and ends every session', async ({ page, api }) => {
  const account = await control<Account>('customer');
  const { access, refresh } = await api.login(account);
  const created = await api.send('POST', '/api/subscriptions/create-stripe-subscription', access, { planId: 'sub.monthly', paymentMethodId: account.card, requestId: crypto.randomUUID() });
  await control('stripe/confirm', { clientSecret: created.body.paymentIntentClientSecret });
  await signIn(page, account, '/settings');

  const remove = async () => {
    await page.getByLabel('Password', { exact: true }).fill(account.password);
    await page.getByRole('button', { name: 'Yes, delete my account' }).click();
  };
  await page.getByRole('button', { name: 'Delete account' }).click();
  await control('stripe/outage', { userId: account.id, on: true });
  await remove();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(`${urls.web}/settings`);
  expect((await api.send('GET', '/api/users/me', access)).status).toBe(200);

  await control('stripe/outage', { userId: account.id, on: false });
  await remove();
  await expect(page.getByText('Your account was deleted.')).toBeVisible();
  expect(await control('stripe/state', { userId: account.id })).toMatchObject({ subscriptions: [{ status: 'canceled' }] });
  expect((await api.send('POST', '/api/auth/refresh', null, { refreshToken: refresh })).status).toBe(401);
  expect((await api.tryLogin(account)).status).toBe(401);
});
