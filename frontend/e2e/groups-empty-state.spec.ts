import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

test.describe('Group empty-state clarity', () => {
  test('new group with no polls shows empty history message and create CTA @feature-h', async ({ browser }) => {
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
            name: 'Fresh empty group',
            description: 'No events yet',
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
      await expect(page.getByRole('heading', { name: 'Fresh empty group' })).toBeVisible();
      await expect(page.getByText('Group history')).toBeVisible();
      await expect(page.getByText('No polls yet for this group. Create the first one above.')).toBeVisible();

      const createButton = page.getByRole('button', { name: 'Create from group defaults' });
      await expect(createButton).toBeVisible();
      await expect(createButton).toBeEnabled();

      await createButton.click();
      await expect(page.getByText('Created from group: Fresh empty group')).toBeVisible();
    } finally {
      await context.close().catch(() => undefined);
    }
  });
});
