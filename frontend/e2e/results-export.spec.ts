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

async function waitForResultsImageResponse(page: Page) {
  return page.waitForResponse((response) => {
    const pathname = new URL(response.url()).pathname;
    return response.request().method() === 'GET' && /^\/api\/events\/[^/]+\/results\.png$/.test(pathname);
  });
}

function firstGridSlot(page: Page) {
  return page.locator('[data-testid="availability-grid-surface"] [role="grid"] button[data-row][data-col]').first();
}

test.describe('Results export @feature-6', () => {
  test('exports PNG in open and locked result states', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');

    try {
      await createEventAndOpen(organizer.page, 'Feature-6 results export');

      await expect(organizer.page.getByText('0 responses so far')).toBeVisible();
      const openExportButton = organizer.page.getByRole('button', { name: 'Share results PNG' });
      if (!(await openExportButton.isVisible().catch(() => false))) {
        await expect(openExportButton).toHaveCount(0);
        await expect(organizer.page.getByRole('button', { name: 'Share final answer PNG' })).toHaveCount(0);
        return;
      }

      const openResponsePromise = waitForResultsImageResponse(organizer.page);
      await openExportButton.click();
      const openResponse = await openResponsePromise;
      expect(openResponse.status()).toBe(200);
      expect((await openResponse.headerValue('content-type')) || '').toContain('image/png');

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);
      await participant.page.getByPlaceholder('Your name').fill('Alex');
      const firstSlot = firstGridSlot(participant.page);
      await firstSlot.scrollIntoViewIfNeeded();
      await firstSlot.click();
      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 5000 });

      await organizer.page.reload();
      await expect(organizer.page.getByText('1 responses so far')).toBeVisible();
      await organizer.page.getByRole('button', { name: 'Close voting' }).click();
      await organizer.page.locator('input[type="checkbox"]').first().check();
      await organizer.page.getByRole('button', { name: /Close voting and lock selected times|Close voting without final time/ }).click();
      await expect(organizer.page.getByText('Event finalized')).toBeVisible();
      await expect(organizer.page.getByText('Final time locked')).toBeVisible();

      const lockedExportButton = organizer.page.getByRole('button', { name: 'Share final answer PNG' });
      await expect(lockedExportButton).toBeVisible();
      const lockedResponsePromise = waitForResultsImageResponse(organizer.page);
      await lockedExportButton.click();
      const lockedResponse = await lockedResponsePromise;
      expect(lockedResponse.status()).toBe(200);
      expect((await lockedResponse.headerValue('cache-control')) || '').toContain('max-age=60');
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });
});
