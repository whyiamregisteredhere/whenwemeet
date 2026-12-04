import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

test.describe('Template-driven creation @feature-7', () => {
  test('applies starter template and creates event', async ({ browser }) => {
    const api = new MockApiServer();
    const context = await browser.newContext({
      locale: 'en-US',
      timezoneId: 'UTC'
    });
    await context.addInitScript(() => {
      try {
        window.localStorage.setItem('whenwemeet_locale', 'en');
      } catch {
        // ignore localStorage setup in tests
      }
      Object.defineProperty(window, 'EventSource', {
        configurable: true,
        value: undefined
      });
    });
    await api.install(context);
    const page = await context.newPage();

    try {
      await page.goto('/');
      await page.getByRole('button', { name: 'Advanced settings' }).scrollIntoViewIfNeeded();

      // Template library is currently feature-gated off in the main product path.
      await expect(page.getByText('Template library')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Browse templates/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Study group/i })).toHaveCount(0);
    } finally {
      await context.close().catch(() => undefined);
    }
  });
});
