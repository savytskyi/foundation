import { describe, expect, test, vi } from 'vitest';

const loaded = vi.hoisted(() => [] as string[]);

vi.mock('../payments/StripeLayout', () => (loaded.push('stripe'), { StripeLayout: () => null }));
vi.mock('../features/store/StorePage', () => (loaded.push('store'), { StorePage: () => null }));
vi.mock('../features/profile/ProfilePage', () => {
  loaded.push('profile');
  throw new Error('This version is gone');
});

import { preloadPage } from './pages';

describe('preloadPage', () => {
  test('downloads only what the first page needs', async () => {
    await preloadPage('/store');
    expect(loaded.sort()).toEqual(['store', 'stripe']);
  });

  test('leaves unknown addresses and failed downloads to the page itself', async () => {
    await expect(preloadPage('/unknown')).resolves.toEqual([]);
    await expect(preloadPage('/profile')).resolves.toMatchObject([{ status: 'rejected' }]);
  });
});
