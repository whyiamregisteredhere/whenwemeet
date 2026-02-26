import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

test.describe('Persistent groups lifecycle @feature-13', () => {
  test('creates group polls and filters recurring history', async ({ browser }) => {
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
      const groupCreate = await page.evaluate(async () => {
        const response = await fetch('/api/groups', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Engineering Circle',
            description: 'Weekly planning and recurring scheduling cadence.',
            default_event_type: 'recurring',
            event_timezone: 'UTC',
            slot_duration_minutes: 30,
            proposed_slots: [
              { weekday: 2, time: '18:00' },
              { weekday: 4, time: '18:00' }
            ]
          })
        });
        return response.json();
      });

      const groupSlug = String(groupCreate?.group?.slug || '');
      expect(groupSlug).not.toBe('');

      await page.goto(`/g/${groupSlug}`);
      await expect(page.getByRole('heading', { name: 'Engineering Circle' })).toBeVisible();
      await expect(page.getByText('Group history')).toBeVisible();

      await page.getByPlaceholder('Engineering Circle weekly sync').fill('Engineering weekly');
      await page.getByRole('button', { name: 'Create from group defaults' }).click();
      await expect(page.getByText('Created from group: Engineering Circle')).toBeVisible();

      await page.getByLabel('Event type').selectOption('one_time');
      await page.getByPlaceholder('Engineering Circle weekly sync').fill('Quarterly planning');
      await page.getByRole('button', { name: 'Create from group defaults' }).click();
      await expect(page.getByText('Quarterly planning')).toBeVisible();

      await page.getByRole('button', { name: 'Recurring only' }).click();
      await expect(page.getByText('Recurring poll history')).toBeVisible();
      await expect(page.getByText('Engineering weekly')).toBeVisible();
      await expect(page.getByText('Quarterly planning')).not.toBeVisible();
    } finally {
      await context.close().catch(() => undefined);
    }
  });
});
