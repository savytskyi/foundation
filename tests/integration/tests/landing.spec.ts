import { control, expect, openAdmin, plan, signUp, test, urls, type Admin } from '../lib/fixtures';

const CAMPAIGN = '?utm_source=newsletter&utm_campaign=winter&gclid=click-1';
const banner = '[data-consent-banner]';

test('a visitor goes from the pricing page to a paid plan', async ({ page }) => {
  await page.goto(`${urls.landing}/pricing`);
  await page.getByRole('link', { name: 'Choose Monthly' }).click();
  await expect(page).toHaveURL(`${urls.web}/signup?plan=sub.monthly`);
  await signUp(page);

  await expect(page).toHaveURL(`${urls.web}/billing?plan=sub.monthly`);
  await expect(page.locator('article[aria-current]')).toContainText('Monthly');
  await page.getByRole('button', { name: 'Add payment method' }).click();
  await expect(page.getByText('VISA ending in 4242')).toBeVisible();
  await plan(page, 'Monthly').getByRole('button', { name: 'Subscribe' }).click();
  await expect(page.getByText('Monthly subscription started.')).toBeVisible({ timeout: 15_000 });
  await expect(plan(page, 'Monthly').getByRole('button', { name: 'Active' })).toBeDisabled();
});

test('a visitor goes from the pricing page to a one-time purchase', async ({ page }) => {
  await page.goto(`${urls.landing}/pricing`);
  await page.getByRole('link', { name: 'Get Premium Pack' }).click();
  await expect(page).toHaveURL(`${urls.web}/signup?product=premium_package`);
  await signUp(page);

  await expect(page).toHaveURL(`${urls.web}/store?product=premium_package`);
  await page.getByRole('link', { name: 'billing', exact: true }).click();
  await page.getByRole('button', { name: 'Add payment method' }).click();
  await expect(page.getByText('VISA ending in 4242')).toBeVisible();
  await page.goto(`${urls.web}/store?product=premium_package`);
  await page.locator('article[aria-current]').getByRole('button', { name: 'Buy now' }).click();
  await expect(page.getByText('Premium Pack purchased successfully.')).toBeVisible();
  await expect(page.locator('article[aria-current]').getByRole('button', { name: 'Owned' })).toBeDisabled();
});

test('the log-in link opens the sign-in page', async ({ page }) => {
  await page.goto(urls.landing);
  await page.locator(`a[href="${urls.web}/login"]`).first().click();
  await expect(page).toHaveURL(`${urls.web}/login`);
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

for (const [choice, button] of [['before a choice', null], ['after declining', '[data-consent-decline]']] as const) {
  test(`nothing is tracked or passed on ${choice}`, async ({ page, outside }) => {
    await page.goto(`${urls.landing}/pricing${CAMPAIGN}`);
    await expect(page.locator(banner)).toBeVisible();
    if (button) await page.locator(button).click();
    await page.waitForLoadState('networkidle');
    expect([...outside]).toEqual([]);
    expect(await page.context().cookies()).toEqual([]);

    await page.getByRole('link', { name: 'Choose Monthly' }).click();
    await expect(page).toHaveURL(`${urls.web}/signup?plan=sub.monthly`);
  });
}

test('analytics consent passes the campaign on, but no advertising id', async ({ page, outside, browser }) => {
  await page.goto(`${urls.landing}/pricing${CAMPAIGN}`);
  await page.locator('[data-consent-manage]').click();
  await page.locator('[data-consent-analytics]').check({ force: true });
  await page.locator('[data-consent-save]').click();
  const link = page.getByRole('link', { name: 'Choose Monthly' });
  await expect(link).toHaveAttribute('href', /utm_source=newsletter/);
  await expect.poll(() => [...outside]).toEqual(['posthog.eco.test']);

  await link.click();
  await expect(page).toHaveURL(/signup\?plan=sub\.monthly&utm_source=newsletter&utm_campaign=winter$/);
  // A link proves no consent, so the web app asks again before it stores or sends the campaign.
  expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({});
  await page.getByRole('checkbox', { name: /analytics/i }).check();
  await page.getByRole('button', { name: 'Save choices' }).click();
  const { email } = await signUp(page, 'Campaign Visitor');
  await expect(page).toHaveURL(/\/billing\?plan=sub\.monthly/);

  // Marketing data that the visitor agreed to reaches the people who need it.
  const admin = await control<Admin>('admin', { role: 'SUPPORT' });
  const panel = await browser.newPage();
  await openAdmin(panel, admin);
  await panel.getByLabel('Search users').fill(email);
  await panel.getByRole('button', { name: 'Search' }).click();
  await panel.getByRole('link', { name: 'Campaign Visitor' }).click();
  await expect(panel.locator('.code-block')).toContainText('"utmSource": "newsletter"');
  await expect(panel.locator('.code-block')).not.toContainText('click-1');
  await panel.close();
});

test('withdrawing consent stops tracking', async ({ page, outside }) => {
  await page.goto(`${urls.landing}/${CAMPAIGN}`);
  await page.locator('[data-consent-accept]').click();
  await expect.poll(() => [...outside].sort()).toEqual(['connect.facebook.net', 'posthog.eco.test', 'www.googletagmanager.com']);

  await page.evaluate(() => {
    localStorage.setItem('landing-template:consent', JSON.stringify({ version: 2, analytics: false, marketing: false }));
    window.dispatchEvent(new Event('site:consent-changed'));
  });
  await page.waitForEvent('load');
  outside.clear();
  await page.goto(`${urls.landing}/pricing`);
  await page.waitForLoadState('networkidle');
  expect([...outside]).toEqual([]);
  await expect(page.getByRole('link', { name: 'Choose Monthly' })).toHaveAttribute('href', `${urls.web}/signup?plan=sub.monthly`);
});
