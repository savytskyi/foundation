import { expect, test } from './fixtures';
import { signedIn } from './mockApi';

test('the first Tab offers a way past the navigation', async ({ page }) => {
  await signedIn(page);
  await page.goto('/profile');
  await expect(page.getByLabel('Full name')).toBeVisible();

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Full name')).toBeFocused();
});

test('opening another page announces it and starts at its content', async ({ page }) => {
  await signedIn(page);
  await page.goto('/dashboard');
  await expect(page).toHaveTitle('Overview · My SaaS');

  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Settings' }).press('Enter');
  await expect(page).toHaveTitle('Settings · My SaaS');
  await expect(page.getByRole('main')).toBeFocused();
});

test('Enter saves the profile', async ({ page, api }) => {
  await signedIn(page);
  await page.goto('/profile');
  await page.getByLabel('Full name').fill('Jane Builder');
  await page.keyboard.press('Enter');

  await expect(page.getByText('Profile updated successfully.')).toBeVisible();
  expect(api.bodyOf('PUT /api/settings/profile')).toMatchObject({ name: 'Jane Builder', birthdate: '1990-04-12' });
});
