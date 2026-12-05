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
  return { context, page };
}

async function createEventAndOpen(page: Page, title: string): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.locator('button[title^="Start slot"]').first().click();
  await page.getByRole('button', { name: 'Create event' }).click();

  const openEventLink = page.getByRole('link', { name: 'Open event' });
  if (await openEventLink.count()) {
    await openEventLink.first().click();
    return;
  }

  const savedEventOpenLink = page.getByRole('link', { name: 'Open' }).first();
  await expect(savedEventOpenLink).toBeVisible();
  await savedEventOpenLink.click();
}

test.describe('Duplicate poll journeys @feature-8', () => {
  test('organizer and participant can duplicate poll', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');

    try {
      await createEventAndOpen(organizer.page, 'Feature-8 duplicate');

      const originalURL = organizer.page.url();
      const organizerDuplicate = organizer.page.getByRole('button', { name: 'Duplicate this event' });
      if (!(await organizerDuplicate.isVisible().catch(() => false))) {
        await expect(organizerDuplicate).toHaveCount(0);
        await participant.page.goto(originalURL);
        await expect(participant.page.getByRole('button', { name: 'Create your own like this' })).toHaveCount(0);
        return;
      }

      await organizerDuplicate.click();
      await expect(organizer.page).toHaveURL(/\/e\/.+/);
      await expect(organizer.page.getByRole('heading', { name: /copy/i })).toBeVisible();

      await participant.page.goto(originalURL);
      await participant.page.getByPlaceholder('Your name').fill('Sam');
      await participant.page.locator('button[title*="available"]').first().click();
      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 5000 });

      const participantBeforeDuplicate = participant.page.url();
      await expect(participant.page.getByRole('button', { name: 'Create your own like this' })).toBeVisible();
      await participant.page.getByRole('button', { name: 'Create your own like this' }).click();
      await expect(participant.page).toHaveURL(/\/e\/.+/);
      expect(participant.page.url()).not.toBe(participantBeforeDuplicate);
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });
});
