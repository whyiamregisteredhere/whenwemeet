import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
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
      // ignore localStorage setup in tests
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

test.describe('Duplicate poll journeys @feature-8', () => {
  test('organizer and participant can duplicate poll', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Feature-8 duplicate');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      const originalURL = organizer.page.url();
      await organizer.page.getByRole('button', { name: 'Duplicate this event' }).click();
      await expect(organizer.page).toHaveURL(/\/e\/.+/);
      await expect(organizer.page.getByRole('heading', { name: /copy/i })).toBeVisible();

      await participant.page.goto(originalURL);
      await participant.page.getByPlaceholder('Your name').fill('Sam');
      await participant.page.locator('button[title*="available"]').first().click();
      await expect(participant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });

      const participantBeforeDuplicate = participant.page.url();
      await participant.page.getByRole('button', { name: 'Create your own like this' }).click();
      await expect(participant.page).toHaveURL(/\/e\/.+/);
      expect(participant.page.url()).not.toBe(participantBeforeDuplicate);
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });
});
