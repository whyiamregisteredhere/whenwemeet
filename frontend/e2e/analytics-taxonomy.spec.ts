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
    timezoneId,
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('whenwemeet_locale', 'en');
    } catch {
      // Ignore local storage write failures in test setup.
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

test.describe('Analytics taxonomy bridge @feature-2', () => {
  test('create, share, and finalize surfaces remain functional', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, 'UTC');

    try {
      await session.page.goto('/');
      await session.page.getByLabel('Title').fill('Feature-2 telemetry smoke');
      await session.page.locator('button[title^="Start slot"]').first().click();
      const createResponsePromise = session.page.waitForResponse(
        (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
      );
      await session.page.getByRole('button', { name: 'Create event' }).click();
      const createResponse = await createResponsePromise;
      await expect(createResponse.status()).toBe(201);
      const payload = (await createResponse.json()) as { slug: string };

      await session.page.goto(`/e/${payload.slug}`);
      const sharePanel = session.page.getByTestId('organizer-share-panel');
      await expect(sharePanel).toBeVisible();
      await expect(sharePanel.getByRole('button', { name: /Copy link|Share|Share event/i }).first()).toBeVisible();
      await expect(session.page.getByRole('button', { name: 'Close voting' })).toBeEnabled();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
