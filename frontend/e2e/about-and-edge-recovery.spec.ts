import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

test.describe('Positioning page and edge-link recovery coverage', () => {
  test('about route redirects to the current why page and shows the hero contract @feature-i', async ({ browser }) => {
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
      await page.goto('/about');
      await expect(page).toHaveURL(/\/why-whenwemeet$/);
      await expect(page.getByRole('heading', { name: 'The fastest way to find a group time' })).toBeVisible();
      await expect(page.getByText('No signup')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Create event' }).first()).toBeVisible();
    } finally {
      await context.close().catch(() => undefined);
    }
  });

  test('event-not-found page has recovery CTA that navigates to current create flow @feature-i', async ({ browser }) => {
    const api = new MockApiServer();
    const context = await browser.newContext({
      locale: 'en-US',
      timezoneId: 'UTC'
    });
    await context.addInitScript(() => {
      Object.defineProperty(window, 'EventSource', {
        configurable: true,
        value: undefined
      });
    });
    await api.install(context);
    const page = await context.newPage();

    try {
      await page.goto('/e/not-found-slug');
      await expect(page.getByRole('heading', { name: 'Event not found' })).toBeVisible();
      await page.getByRole('link', { name: 'Create new event' }).click();
      await expect(page).toHaveURL('/');
      await expect(page.locator('h1', { hasText: 'Create event' })).toBeVisible();
    } finally {
      await context.close().catch(() => undefined);
    }
  });

  test('organizer-unavailable page has recovery CTA that navigates to current create flow @feature-i', async ({ browser }) => {
    const api = new MockApiServer();
    const context = await browser.newContext({
      locale: 'en-US',
      timezoneId: 'UTC'
    });
    await context.addInitScript(() => {
      try {
        const slug = 'missing-org-event';
        const organizerKey = `whenwemeet:org:${slug}`;
        const organizerEventsKey = 'whenwemeet:org:events';
        const organizerEvents = [
          {
            slug,
            title: 'Missing event',
            eventType: 'one_time',
            shareUrl: `${window.location.origin}/e/${slug}`,
            createdAt: new Date(0).toISOString(),
            updatedAt: new Date(0).toISOString()
          }
        ];
        window.localStorage.setItem(organizerKey, 'org-token');
        window.localStorage.setItem(organizerEventsKey, JSON.stringify(organizerEvents));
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
      await page.goto('/e/missing-org-event');
      await expect(page.getByRole('heading', { name: 'Event unavailable' })).toBeVisible();
      await page.getByRole('link', { name: 'Create new event' }).click();
      await expect(page).toHaveURL('/');
      await expect(page.locator('h1', { hasText: 'Create event' })).toBeVisible();
    } finally {
      await context.close().catch(() => undefined);
    }
  });
});
