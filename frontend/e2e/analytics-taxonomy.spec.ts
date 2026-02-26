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
      window.localStorage.setItem('when2plan_locale', 'en');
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
      await session.page.getByRole('button', { name: 'Create event' }).click();
      await expect(session.page.getByRole('heading', { name: 'Event ready' })).toBeVisible();

      await session.page.getByRole('link', { name: 'Open event' }).click();
      await expect(session.page.getByText('Share event')).toBeVisible();
      await session.page.locator('summary', { hasText: /Optional organizer tool: lock final time/i }).click();
      await expect(session.page.getByRole('button', { name: 'Finalize event' })).toBeEnabled();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
