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
        window.localStorage.setItem('when2plan_locale', 'en');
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
      await expect(page.getByText('Template library')).toBeVisible();

      await page.getByRole('button', { name: /Study group/i }).click();
      await expect(page.getByLabel('Title')).toHaveValue('Study Group Session');

      await page.getByRole('button', { name: 'Create event' }).click();
      await expect(page.getByRole('heading', { name: 'Event ready' })).toBeVisible();
      await expect(page.getByText('Created from template: Study group')).toBeVisible();
    } finally {
      await context.close().catch(() => undefined);
    }
  });
});

