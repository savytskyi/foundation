import { expect, test, type Page } from '@playwright/test';
import { adminSession, api, PASSWORD, registerCustomer, totp, openSession } from './backend';

const code = (page: Page, index = 0) => page.getByLabel('Admin MFA code').nth(index);

// A blocked script, style or request would otherwise go unnoticed.
test.beforeEach(({ page }) => {
  page.on('console', (message) => {
    expect(message.text()).not.toContain('Content Security Policy');
  });
});

test('a new admin is promoted, enrolls, works and signs out', async ({ browser }) => {
  const person = await registerCustomer('Newhire');

  const bossContext = await browser.newContext();
  await openSession(bossContext, await adminSession('admin@example.com'));
  const boss = await bossContext.newPage();
  await boss.goto('/users');
  await expect(boss.getByLabel('Search users')).toBeVisible();
  await boss.keyboard.press('Tab');
  await expect(boss.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await boss.keyboard.press('Enter');
  await expect(boss.getByRole('main')).toBeFocused();
  await boss.getByLabel('Search users').fill(person.email);
  await boss.getByRole('button', { name: 'Search' }).click();
  await boss.getByRole('link', { name: 'Newhire' }).click();
  await boss.getByLabel('Staff access').check();
  await boss.getByLabel('Email verified').check();
  await boss.getByLabel('Admin role').selectOption('BILLING');
  await code(boss).fill(totp());
  await boss.getByRole('button', { name: 'Save user' }).click();
  await expect(boss.getByRole('group', { name: 'Confirm changes to Newhire' })).toContainText('Staff access: no → yes');
  await boss.getByRole('button', { name: 'Confirm changes' }).click();
  await expect(boss.getByText('User updated.')).toBeVisible();
  await bossContext.close();

  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/products');
  await page.getByLabel('Email').fill(person.email);
  await page.getByLabel('Password').fill('wrong-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('Invalid credentials');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Start MFA setup' }).click();
  const secret = await page.locator('.field-value').innerText();
  await page.getByLabel('Verification code').fill(totp(secret));
  await page.getByRole('button', { name: 'Verify and continue' }).click();

  // Back on the page that asked for the sign-in, with the rights of the role.
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create product' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();

  const [cookie] = await context.cookies(`${process.env.E2E_API_URL || 'http://localhost:3100'}/api/admin/auth`);
  expect(cookie).toMatchObject({ name: 'admin_refresh_token', httpOnly: true });
  await page.getByRole('button', { name: 'Logout' }).click();
  await expect(page.getByRole('heading', { name: 'Admin Sign In' })).toBeVisible();

  // The stolen cookie of an ended session is worthless.
  await context.addCookies([cookie]);
  await page.goto('/users');
  await expect(page.getByRole('heading', { name: 'Admin Sign In' })).toBeVisible();
  await context.close();
});

test('a support admin sees users but gets no privileged controls, also by address', async ({ context, page }) => {
  const customer = await registerCustomer('Reader');
  await openSession(context, await adminSession('support@example.com'));

  await page.goto(`/users/${customer.id}`);
  await expect(page.getByRole('heading', { name: 'Reader' })).toBeVisible();
  await expect(page.getByLabel('Email', { exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Grant purchase' })).toHaveCount(0);

  await page.goto('/products');
  await expect(page.getByText(/requires a billing or super admin role/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Edit|Create)/ })).toHaveCount(0);
});

test('credits that changed in the meantime are not overwritten', async ({ context, page }) => {
  const boss = await adminSession('admin@example.com');
  const customer = await registerCustomer('Spender');
  await openSession(context, boss);
  await page.goto(`/users/${customer.id}`);
  await page.getByRole('spinbutton', { name: 'Credits' }).fill('20');
  await code(page).fill(totp());
  await page.getByRole('button', { name: 'Save user' }).click();
  await page.getByRole('button', { name: 'Confirm changes' }).waitFor();

  await api('PATCH', `/api/admin/users/${customer.id}`, boss.token, { credits: 7, mfaCode: totp() });
  await page.getByRole('button', { name: 'Confirm changes' }).click();

  await expect(page.getByRole('alert')).toContainText('Credits changed from 0 to 7');
  expect((await api('GET', `/api/admin/users/${customer.id}`, boss.token)).body.credits).toBe(7);
});

test('a grant whose answer is lost can be repeated without granting twice', async ({ context, page }) => {
  const boss = await adminSession('admin@example.com');
  const customer = await registerCustomer('Lucky');
  await openSession(context, boss);
  let isAnswerLost = true;
  await page.route('**/purchases', async (route) => {
    if (isAnswerLost && route.request().method() === 'POST') {
      isAnswerLost = false;
      await route.fetch();
      await route.abort();
    } else {
      await route.continue();
    }
  });

  await page.goto(`/users/${customer.id}`);
  await code(page, 2).fill(totp());
  await page.getByRole('button', { name: 'Grant purchase' }).click();
  await expect(page.getByRole('alert')).toContainText('did not confirm this grant');
  await code(page, 2).fill(totp());
  await page.getByRole('button', { name: 'Grant purchase' }).click();

  await expect(page.getByText('Purchase granted.')).toBeVisible();
  expect((await api('GET', `/api/admin/users/${customer.id}`, boss.token)).body.oneTimePurchases).toHaveLength(1);
});

test('saving an outdated catalog form keeps the newer price', async ({ context, page }) => {
  const boss = await adminSession('admin@example.com');
  const name = `Pack ${Date.now()}`;
  const { body: product } = await api('POST', '/api/admin/products', boss.token, { name, priceCents: 100, mfaCode: totp() });
  await openSession(context, boss);
  await page.goto('/products');
  await page.getByRole('button', { name: `Edit ${name}` }).click();

  await api('PATCH', `/api/admin/products/${product.id}`, boss.token, { priceCents: 250, mfaCode: totp() });
  await page.getByLabel('Description').fill('Now with a description');
  await code(page).fill(totp());
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Product updated.')).toBeVisible();

  const products = (await api('GET', '/api/admin/products', boss.token)).body as { id: string }[];
  expect(products.find(({ id }) => id === product.id)).toMatchObject({ priceCents: 250, description: 'Now with a description' });
});

test('unsaved edits are not lost by a stray click', async ({ context, page }) => {
  const customer = await registerCustomer('Draft');
  await openSession(context, await adminSession('admin@example.com'));
  await page.goto(`/users/${customer.id}`);
  await page.getByLabel('Bio').fill('Half-written');

  const dismissed = page.waitForEvent('dialog').then((dialog) => dialog.dismiss());
  await page.getByRole('link', { name: 'Products' }).click();
  await dismissed;
  await expect(page.getByLabel('Bio')).toHaveValue('Half-written');

  const accepted = page.waitForEvent('dialog').then((dialog) => dialog.accept());
  await page.getByRole('link', { name: 'Products' }).click();
  await accepted;
  await expect(page.getByRole('heading', { name: 'Products', exact: true })).toBeVisible();
});

test('every page fits a phone', async ({ context, page }) => {
  const customer = await registerCustomer('Phone');
  await openSession(context, await adminSession('admin@example.com'));
  await page.setViewportSize({ width: 375, height: 800 });

  for (const path of ['/users', `/users/${customer.id}`, '/products', '/subscription-plans']) {
    await page.goto(path);
    await expect(page.getByRole('region').first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});
