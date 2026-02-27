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
      window.localStorage.setItem('when2plan_locale', 'en');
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

test.describe('Share links @feature-4', () => {
  test('create flow exposes /s share URL and route resolves to event page', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const guest = await createSession(browser, api, 'UTC');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Feature-4 share link');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await expect(organizer.page.getByRole('heading', { name: 'Event ready' })).toBeVisible();

      const shareText = await organizer.page.locator('p.break-all.rounded-lg.bg-soft').first().innerText();
      expect(shareText).toContain('/s/');

      await guest.page.goto(shareText.trim());
      await expect(guest.page).toHaveURL(/\/e\/.+/);
      await expect(guest.page.getByRole('heading', { name: 'Feature-4 share link' })).toBeVisible();
    } finally {
      await guest.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });
});
