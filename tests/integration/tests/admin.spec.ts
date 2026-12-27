import { control, credits, entitledPlans, expect, openAdmin, signIn, subscribe, test, totp, urls, type Account, type Admin } from '../lib/fixtures';

const newAdmin = (role: string) => control<Admin>('admin', { role });

test('an admin signs in with a code, and the session survives a reload', async ({ page }) => {
  const admin = await newAdmin('SUPER_ADMIN');
  await openAdmin(page, admin);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Users' })).toBeVisible();
  const cookies = await page.context().cookies(`${urls.api}/api/admin/auth`);
  expect(cookies).toMatchObject([{ name: 'admin_refresh_token', httpOnly: true }]);
  // The access token must not be stored where a script could find it later.
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('eyJ');
});

test('neither a customer nor an admin without a code gets into the admin API', async ({ api }) => {
  const customer = await control<Account>('customer');
  const admin = await newAdmin('SUPER_ADMIN');
  const customerToken = (await api.login(customer)).access;
  const adminByCustomerLogin = (await api.login(admin)).access;
  for (const token of [null, customerToken, adminByCustomerLogin]) {
    expect((await api.send('GET', '/api/admin/users', token)).status).toBe(token ? 403 : 401);
  }
  const wrong = await api.send('POST', '/api/admin/auth/login', null, { email: admin.email, password: admin.password, mfaCode: '000000' });
  expect(wrong.status).toBe(401);
});

test('credits set by billing appear in the customer\'s app; support cannot set them', async ({ page, api, browser, address }) => {
  const account = await control<Account>('customer', { name: 'Credit Customer' });
  const billing = await newAdmin('BILLING');
  await openAdmin(page, billing, `/users/${account.id}`);
  await page.getByRole('spinbutton', { name: 'Credits' }).fill('25');
  await page.getByLabel('Admin MFA code').first().fill(totp(billing.secret));
  await page.getByRole('button', { name: 'Save user' }).click();
  await page.getByRole('button', { name: 'Confirm changes' }).click();
  await expect(page.getByText('User updated.')).toBeVisible();

  const { access } = await api.login(account);
  expect(await credits(api, access)).toBe(25);
  const context = await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-For': address } });
  const web = await context.newPage();
  await signIn(web, account);
  await expect(web.getByText('25', { exact: true }).first()).toBeVisible();
  await context.close();

  const support = await newAdmin('SUPPORT');
  const token = await api.adminLogin(support);
  const refused = await api.send('PATCH', `/api/admin/users/${account.id}`, token, { credits: 99, mfaCode: totp(support.secret) });
  expect(refused.status).toBe(403);
});

test('a granted plan gives access in every client, and admins see it', async ({ page, api }) => {
  const account = await control<Account>('customer', { name: 'Granted Customer' });
  const billing = await newAdmin('BILLING');
  await openAdmin(page, billing, `/users/${account.id}`);
  await page.getByLabel('Admin MFA code').nth(1).fill(totp(billing.secret));
  await page.getByRole('button', { name: 'Apply subscription' }).click();
  await expect(page.getByText('Subscription updated.')).toBeVisible();
  await expect(page.getByText('Has access').first()).toBeVisible();
  const { access } = await api.login(account);
  expect(await entitledPlans(api, access)).toHaveLength(1);
});

test('purchases and refunds of a customer are visible to support', async ({ page, api }) => {
  const account = await control<Account>('customer', { name: 'Paying Customer' });
  const { access } = await api.login(account);
  await subscribe(api, account, access);
  const support = await newAdmin('SUPPORT');
  await openAdmin(page, support, `/users/${account.id}`);
  await expect(page.getByText('Has access').first()).toBeVisible();
  await control('stripe/refund', { userId: account.id });
  await page.reload();
  await expect(page.getByText('No access').first()).toBeVisible();
});

test('disabling a customer ends the session on every device', async ({ page, browser, address, api }) => {
  const account = await control<Account>('customer', { name: 'Disabled Customer' });
  const context = await browser.newContext({ extraHTTPHeaders: { 'X-Forwarded-For': address } });
  const web = await context.newPage();
  await signIn(web, account);
  const mobile = await api.login(account);

  const boss = await newAdmin('SUPER_ADMIN');
  await openAdmin(page, boss, `/users/${account.id}`);
  await page.getByLabel('Status').selectOption('INACTIVE');
  await page.getByLabel('Admin MFA code').first().fill(totp(boss.secret));
  await page.getByRole('button', { name: 'Save user' }).click();
  await page.getByRole('button', { name: 'Confirm changes' }).click();
  await expect(page.getByText('User updated.')).toBeVisible();

  await web.goto(`${urls.web}/billing`);
  await expect(web).toHaveURL(`${urls.web}/login`);
  expect((await api.send('GET', '/api/users/me', mobile.access)).status).toBe(401);
  expect((await api.send('POST', '/api/auth/refresh', null, { refreshToken: mobile.refresh })).status).toBe(401);
  expect((await api.tryLogin(account)).status).toBe(401);
  await context.close();
});

test('a demoted admin loses the panel at once', async ({ api }) => {
  const [boss, other] = [await newAdmin('SUPER_ADMIN'), await newAdmin('BILLING')];
  const [bossToken, otherToken] = [await api.adminLogin(boss), await api.adminLogin(other)];
  expect((await api.send('GET', '/api/admin/users', otherToken)).status).toBe(200);
  const demoted = await api.send('PATCH', `/api/admin/users/${other.id}`, bossToken, { isStaff: false, mfaCode: totp(boss.secret) });
  expect(demoted.status, JSON.stringify(demoted.body)).toBe(200);
  expect([401, 403]).toContain((await api.send('GET', '/api/admin/users', otherToken)).status);
});

test('billing admins cannot give themselves anything', async ({ api, page }) => {
  const billing = await newAdmin('BILLING');
  await openAdmin(page, billing, `/users/${billing.id}`);
  await expect(page.getByText('Only a super admin can grant billing items to a staff account.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Grant|Apply)/ })).toHaveCount(0);

  // A code signs in once, so the API part uses another admin.
  const other = await newAdmin('BILLING');
  const token = await api.adminLogin(other);
  const code = () => totp(other.secret);
  const answers = await Promise.all([
    api.send('PATCH', `/api/admin/users/${other.id}`, token, { credits: 100, mfaCode: code() }),
    api.send('POST', `/api/admin/users/${other.id}/purchases`, token, { productId: 'credits', quantity: 1, mfaCode: code() }),
    api.send('POST', `/api/admin/users/${other.id}/subscriptions`, token, { planId: 'sub.monthly', hours: 1, mfaCode: code() }),
  ]);
  expect(answers.map(({ status }) => status)).toEqual([403, 403, 403]);
});

test('a price change in the panel is what the customer sees', async ({ api }) => {
  const boss = await newAdmin('SUPER_ADMIN');
  const token = await api.adminLogin(boss);
  const name = `Pack ${Date.now()}`;
  const { body: product } = await api.send('POST', '/api/admin/products', token, { name, priceCents: 100, purchaseEffect: { kind: 'credits' }, value: 10, mfaCode: totp(boss.secret) });
  await api.send('PATCH', `/api/admin/products/${product.id}`, token, { priceCents: 250, mfaCode: totp(boss.secret) });
  const { access } = await api.login(await control<Account>('customer'));
  const { body: products } = await api.send('GET', '/api/products', access);
  expect(products.find((p: { id: string }) => p.id === product.id)).toMatchObject({ priceCents: 250 });
  await api.send('PATCH', `/api/admin/products/${product.id}`, token, { isActive: false, mfaCode: totp(boss.secret) });
});


test('a lost grant response retains its request across reload, parameters and accounts', async ({ page, api }) => {
  const [account, other] = await Promise.all([control<Account>('customer'), control<Account>('customer')]);
  const billing = await newAdmin('BILLING');
  await openAdmin(page, billing, `/users/${account.id}`);
  const saw: { path: string; quantity: number; requestId: string }[] = [];
  const lose = new Set([0, 1, 2]);
  await page.route('**/api/admin/users/*/purchases', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const { quantity, requestId } = route.request().postDataJSON();
    saw.push({ path: new URL(route.request().url()).pathname, quantity, requestId });
    const result = await route.fetch();
    expect(result.status()).toBe(201);
    if (lose.has(saw.length - 1)) return route.abort();
    await route.fulfill({ response: result });
  });

  const submit = async (quantity = '1') => {
    const section = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Grant Purchase', exact: true }) });
    await section.getByLabel('Product').selectOption('credits');
    await section.getByLabel('Quantity').fill(quantity);
    await section.getByLabel('Admin MFA code').fill(totp(billing.secret));
    await section.getByRole('button', { name: 'Grant purchase', exact: true }).click();
  };
  const lost = () => expect(page.getByText('The server did not confirm this grant.', { exact: false })).toBeVisible();

  await submit();
  await lost();
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('mfaCode');
  await page.reload();
  await submit('2');
  await lost();
  await page.goto(`${urls.admin}/users/${other.id}`);
  await submit();
  await lost();
  await page.goto(`${urls.admin}/users/${account.id}`);
  await submit();
  await expect(page.getByText('Purchase granted.')).toBeVisible();
  expect(saw[3].requestId).toBe(saw[0].requestId);
  expect(new Set(saw.map((attempt) => attempt.requestId)).size).toBe(3);
  const { access } = await api.login(account);
  expect(await credits(api, access)).toBe(30);

  await page.locator('section').filter({ has: page.getByRole('heading', { name: 'Grant Purchase', exact: true }) }).getByRole('button', { name: 'Start a new grant' }).click();
  await submit();
  await expect(page.getByText('Purchase granted.')).toBeVisible();
  expect(saw[4].requestId).not.toBe(saw[0].requestId);
  expect(await credits(api, access)).toBe(40);
});

test('retries a committed catalog create after reloading the editor', async ({ page }) => {
  const billing = await newAdmin('BILLING');
  await openAdmin(page, billing, '/products');
  const name = `Credits ${Date.now()}`;
  const requests: string[] = [];
  await page.route('**/api/admin/products', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    requests.push(route.request().postDataJSON().requestId);
    const result = await route.fetch();
    expect(result.status()).toBe(201);
    if (requests.length === 1) return route.abort();
    await route.fulfill({ response: result });
  });
  const create = async () => {
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByLabel('Purchase effect').selectOption('credits');
    await page.getByLabel('Value', { exact: true }).fill('15');
    await page.getByLabel('Admin MFA code').fill(totp(billing.secret));
    await page.getByRole('button', { name: 'Create product', exact: true }).click();
  };
  await create();
  await expect(page.getByText('The server did not confirm', { exact: false })).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('mfaCode');
  await page.reload();
  await create();
  await expect(page.getByText('Product created.', { exact: true })).toBeVisible();
  expect(requests[0]).toBe(requests[1]);
  await expect(page.getByRole('row').filter({ hasText: name })).toHaveCount(1);
});
