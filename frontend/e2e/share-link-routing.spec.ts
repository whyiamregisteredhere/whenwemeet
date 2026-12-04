import type { Browser, BrowserContext } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: import('@playwright/test').Page;
};

async function createSession(browser: Browser, api: MockApiServer, timezoneId: string): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('whenwemeet_locale', 'en');
    } catch {
      // Ignore local storage setup errors.
    }
    Object.defineProperty(window, 'EventSource', {
      configurable: true,
      value: undefined
    });
  });
  await api.install(context);
  const page = await context.newPage();
  return { context, page };
}

async function createEvent(page: import('@playwright/test').Page, title: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.locator('button[title^="Start slot"]').first().click();
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByText('Event created')).toBeVisible();

  const shareText = await page.evaluate(() => {
    const bodyText = document.body?.innerText || '';
    const match = bodyText.match(/https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/s\/[A-Za-z0-9_-]+/);
    return match?.[0] || '';
  });
  expect(shareText).toContain('/s/');
  return shareText.trim();
}

async function createRecurringEvent(page: import('@playwright/test').Page, title: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.getByTestId('event-type-recurring-btn').click();

  const weekdays = page.getByTestId('recurring-weekday-main-group');
  await expect(weekdays).toBeVisible();
  await expect(weekdays.getByRole('button', { name: 'Mon', exact: true })).toBeVisible();
  await expect(weekdays.getByRole('button', { name: 'Wed', exact: true })).toBeVisible();

  await page.locator('[data-slot-key^="1__"][title^="Start slot"]').first().click();
  await page.locator('[data-slot-key^="3__"][title^="Start slot"]').first().click();
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByText('Event created')).toBeVisible();

  const shareText = await page.evaluate(() => {
    const bodyText = document.body?.innerText || '';
    const match = bodyText.match(/https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/s\/[A-Za-z0-9_-]+/);
    return match?.[0] || '';
  });
  expect(shareText).toContain('/s/');
  return shareText.trim();
}

test.describe('Share links @feature-4', () => {
  test('create flow exposes /s share URL and route resolves to event page', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const guest = await createSession(browser, api, 'UTC');

    try {
      const shareText = await createEvent(organizer.page, 'Feature-4 share link');

      await guest.page.goto(shareText.trim());
      await expect(guest.page).toHaveURL(/\/e\/.+/);
      await expect(guest.page.getByRole('heading', { name: 'Feature-4 share link' })).toBeVisible();
    } finally {
      await guest.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('share URL uses crawler-safe /s path for backend metadata delivery', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const guest = await createSession(browser, api, 'UTC');

    try {
      const shareText = await createEvent(organizer.page, 'Feature-4 share metadata');
      const shareUrl = new URL(shareText.trim());
      const slug = shareUrl.pathname.split('/').filter(Boolean).at(-1) || '';

      expect(shareUrl.pathname).toBe(`/s/${slug}`);
      expect(shareUrl.origin).toMatch(/^http:\/\/(localhost|127\.0\.0\.1):\d+$/);

      await guest.page.goto(shareUrl.toString());
      await expect(guest.page).toHaveURL(new RegExp(`/e/${slug}$`));
    } finally {
      await guest.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('recurring share link shows weekdays, not backend reference dates, to voters', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'America/Toronto');
    const guest = await createSession(browser, api, 'America/Toronto');

    try {
      const shareText = await createRecurringEvent(organizer.page, 'Recurring weekday vote');

      await guest.page.goto(shareText);
      await expect(guest.page).toHaveURL(/\/e\/.+/);
      await expect(guest.page.getByRole('heading', { name: 'Recurring weekday vote' })).toBeVisible();

      const grid = guest.page.getByTestId('availability-grid-surface');
      await expect(grid).toBeVisible();
      await expect(grid.getByText('Monday')).toBeVisible();
      await expect(grid.getByText('Wednesday')).toBeVisible();
      await expect(grid.getByText(/Jan/i)).toHaveCount(0);
      await expect(grid.getByText(/2026/)).toHaveCount(0);
    } finally {
      await guest.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });
});
