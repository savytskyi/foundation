import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';
import { signedIn } from './mockApi';

const publicPages = ['/login', '/signup', '/auth/forgot-password', '/auth/reset-password/uid/token'];
const privatePages = ['/dashboard', '/store', '/billing', '/profile', '/settings'];

for (const path of [...publicPages, ...privatePages]) {
  test(`${path} has no detectable WCAG A or AA violations`, async ({ page, api }) => {
    api.acceptPayments();
    if (privatePages.includes(path)) {
      await signedIn(page);
    }
    await page.goto(path);
    await expect(page.getByRole('heading').first()).toBeVisible();
    await expect(page.locator('.loading-state')).toHaveCount(0);

    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target).join(', ')}`)).toEqual([]);
  });
}
