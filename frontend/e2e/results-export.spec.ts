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

async function waitForResultsImageResponse(page: Page) {
  return page.waitForResponse((response) => {
    const pathname = new URL(response.url()).pathname;
    return response.request().method() === 'GET' && /^\/api\/events\/[^/]+\/results\.png$/.test(pathname);
  });
}

test.describe('Results export @feature-6', () => {
  test('exports PNG in open and locked result states', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Feature-6 results export');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      await expect(organizer.page.getByText('Low participation')).toBeVisible();
      const openResponsePromise = waitForResultsImageResponse(organizer.page);
      await organizer.page.getByRole('button', { name: 'Share results PNG' }).click();
      const openResponse = await openResponsePromise;
      expect(openResponse.status()).toBe(200);
      expect((await openResponse.headerValue('content-type')) || '').toContain('image/png');

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);
      await participant.page.getByPlaceholder('Your name').fill('Alex');
      await participant.page.locator('button[title*="available"]').first().click();
      await expect(participant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });

      await organizer.page.reload();
      await expect(organizer.page.getByText('High participation')).toBeVisible();
      await organizer.page.locator('summary', { hasText: /Optional organizer tool: lock final time/i }).click();
      await organizer.page.locator('input[type="checkbox"]').first().check();
      await organizer.page.getByRole('button', { name: 'Finalize event' }).click();
      await expect(organizer.page.getByText('Final times locked')).toBeVisible();

      const lockedResponsePromise = waitForResultsImageResponse(organizer.page);
      await organizer.page.getByRole('button', { name: 'Share results PNG' }).click();
      const lockedResponse = await lockedResponsePromise;
      expect(lockedResponse.status()).toBe(200);
      expect((await lockedResponse.headerValue('cache-control')) || '').toContain('max-age=60');
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });
});

