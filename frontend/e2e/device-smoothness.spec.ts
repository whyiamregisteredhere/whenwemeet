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
      // ignore localStorage setup errors in tests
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

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 2);
}

async function chooseTimezoneOption(page: Page, query: string, optionSecondary: string): Promise<void> {
  await page.getByPlaceholder('Search city, country, or timezone').fill(query);
  await page.getByText(optionSecondary).locator('xpath=ancestor::button[1]').click();
}

test.describe('Device smoothness', () => {
  test('create + voting flow stays usable without horizontal overflow', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/New_York');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Device smoothness smoke');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();
      await assertNoHorizontalOverflow(organizer.page);

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);
      await expect(participant.page.getByPlaceholder('Your name')).toBeVisible();
      await assertNoHorizontalOverflow(participant.page);

      const joinSection = participant.page.locator('section').filter({ hasText: 'Your name:' }).first();
      await joinSection.getByRole('button').first().click();
      await chooseTimezoneOption(participant.page, 'berlin', 'Europe/Berlin · UTC+01:00');
      await expect(joinSection.getByRole('button').first()).toContainText('Berlin');
      await expect(participant.page.getByPlaceholder('Search city, country, or timezone')).toHaveCount(0);
      await assertNoHorizontalOverflow(participant.page);

      await participant.page.getByPlaceholder('Your name').fill('Mobile User');
      await participant.page.locator('button[title*="available"]').first().click();
      await expect(participant.page.getByText('Your vote saved')).toBeVisible({ timeout: 7000 });
      await assertNoHorizontalOverflow(participant.page);
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });
});
