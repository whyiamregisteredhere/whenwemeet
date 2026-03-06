import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

test.describe('About and edge-link recovery coverage', () => {
  test('about page language switch updates localized heading and hero copy @feature-i', async ({ browser }) => {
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
      await page.goto('/about');
      await expect(page.getByRole('heading', { name: 'About whenwemeet.io' })).toBeVisible();

      await page.getByLabel('Language').selectOption('es');
      await expect(page.getByRole('heading', { name: 'Acerca de whenwemeet.io' })).toBeVisible();
      await expect(page.getByText('Planificación visual para eventos únicos y recurrentes.')).toBeVisible();
    } finally {
      await context.close().catch(() => undefined);
    }
  });

  test('event-not-found page has recovery CTA that navigates to create flow @feature-i', async ({ browser }) => {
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
      await expect(page.getByRole('heading', { name: 'Create your availability poll' })).toBeVisible();
    } finally {
      await context.close().catch(() => undefined);
    }
  });

  test('organizer-unavailable page has recovery CTA that navigates to create flow @feature-i', async ({ browser }) => {
    const api = new MockApiServer();
    const context = await browser.newContext({
      locale: 'en-US',
      timezoneId: 'UTC'
    });
    await context.addInitScript(() => {
      try {
        const slug = 'missing-org-event';
        const organizerKey = `commontime:org:${slug}`;
        const organizerEventsKey = 'commontime:org:events';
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
      await expect(page.getByRole('heading', { name: 'Create your availability poll' })).toBeVisible();
    } finally {
      await context.close().catch(() => undefined);
    }
  });
});
