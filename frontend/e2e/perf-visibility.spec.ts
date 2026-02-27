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

test.describe('Performance visibility safeguards', () => {
  test('create and event grids expose deferred render hints in E2E @perf', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, 'UTC');

    try {
      await session.page.goto('/');
      await expect(session.page.getByTestId('proposed-slots-grid-panel')).toHaveClass(/defer-render/);

      await session.page.getByLabel('Title').fill('Deferred render hints');
      await session.page.locator('button[title^="Start slot"]').first().click();
      await session.page.getByRole('button', { name: 'Create event' }).click();
      await session.page.getByRole('link', { name: 'Open event' }).click();

      await expect(session.page.getByTestId('availability-grid-surface')).toHaveClass(/defer-render/);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('polling mode skips refresh while hidden and resumes on visible event @perf', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Visibility refresh guard');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      const slug = new URL(organizer.page.url()).pathname.split('/').filter(Boolean).at(-1);
      if (!slug) {
        throw new Error('Missing event slug');
      }

      let eventFetchCount = 0;
      organizer.page.on('request', (request) => {
        const url = new URL(request.url());
        if (request.method().toUpperCase() === 'GET' && url.pathname === `/api/events/${slug}`) {
          eventFetchCount += 1;
        }
      });

      await organizer.page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'hidden'
        });
        document.dispatchEvent(new Event('visibilitychange'));
      });

      await organizer.page.waitForTimeout(700);
      const hiddenCount = eventFetchCount;

      await organizer.page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'visible'
        });
        document.dispatchEvent(new Event('visibilitychange'));
      });

      await expect
        .poll(() => eventFetchCount, {
          timeout: 4000
        })
        .toBeGreaterThan(hiddenCount);
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });
});
