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

async function chooseTimezoneOption(page: Page, query: string, optionLabelPattern: RegExp): Promise<void> {
  await page.locator('button[aria-haspopup="dialog"]').last().click();
  await page.getByPlaceholder('Search city, country, or timezone').fill(query);
  await page.locator('[role="dialog"]').last().getByRole('option', { name: optionLabelPattern }).first().click();
}

async function createEventAndOpen(page: Page, title: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.locator('button[title^="Start slot"]').first().click();
  await page.getByRole('button', { name: 'Create event' }).click();

  const openEventLink = page.getByRole('link', { name: 'Open event' });
  if (await openEventLink.count()) {
    await openEventLink.first().click();
    return page.url();
  }

  const savedEventOpenLink = page.getByRole('link', { name: 'Open' }).first();
  await expect(savedEventOpenLink).toBeVisible();
  await savedEventOpenLink.click();
  return page.url();
}

function firstGridSlot(page: Page) {
  return page.locator('[data-testid="availability-grid-surface"] [role="grid"] button[data-row][data-col]').first();
}

test.describe('Device smoothness', () => {
  test('create + voting flow stays usable without horizontal overflow', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/New_York');

    try {
      await createEventAndOpen(organizer.page, 'Device smoothness smoke');
      await assertNoHorizontalOverflow(organizer.page);

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);
      await expect(participant.page.getByPlaceholder('Your name')).toBeVisible();
      await assertNoHorizontalOverflow(participant.page);

      const joinSection = participant.page.locator('section').filter({ hasText: 'Your name:' }).first();
      await joinSection.getByRole('button').first().click();
      await chooseTimezoneOption(participant.page, 'berlin', /Berlin/i);
      await expect(joinSection.locator('button[aria-haspopup="dialog"]').first()).toContainText('Berlin');
      await expect(participant.page.getByPlaceholder('Search city, country, or timezone')).toHaveCount(0);
      await assertNoHorizontalOverflow(participant.page);

      await participant.page.getByPlaceholder('Your name').fill('Mobile User');
      await firstGridSlot(participant.page).click();
      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 7000 });
      await assertNoHorizontalOverflow(participant.page);
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });
});
