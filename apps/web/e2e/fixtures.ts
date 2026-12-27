import { test as base } from '@playwright/test';
import { MockApi } from './mockApi';

export const test = base.extend<{ api: MockApi }>({
  // Automatic, so that no test can reach a real server by accident.
  api: [
    async ({ page }, provide) => {
      const api = new MockApi();
      await api.install(page);
      await provide(api);
    },
    { auto: true },
  ],
});

export { expect } from '@playwright/test';
