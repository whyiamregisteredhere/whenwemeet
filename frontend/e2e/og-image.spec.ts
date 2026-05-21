import type { Browser, BrowserContext } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: import('@playwright/test').Page;
};

async function createSession(browser: Browser, api: MockApiServer): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId: 'UTC'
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

test.describe('OG image contract @feature-5', () => {
  test('serves poll og image endpoint with cache headers', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api);

    try {
      await session.page.goto('/');
      await session.page.getByLabel('Title').fill('Feature-5 og image');
      await session.page.locator('button[title^="Start slot"]').first().click();
      await session.page.getByRole('button', { name: 'Create event' }).click();
      await session.page.getByText('Event created').waitFor();
      await session.page.getByText('More share options').click();
      const openEventLink = session.page.getByRole('link', { name: 'Open event' });
      await expect(openEventLink).toBeVisible();

      const openHref = await openEventLink.getAttribute('href');
      const slug = openHref?.split('/').filter(Boolean).at(-1);
      expect(slug).toBeTruthy();

      const response = await session.page.goto(`/og/events/${slug}.png`);
      expect(response).toBeTruthy();
      if (!response) {
        throw new Error('Missing response for OG endpoint');
      }
      expect(response.ok()).toBe(true);
      expect(response.headers()['content-type']).toContain('image/png');
      expect(response.headers()['cache-control']).toContain('max-age=300');
      const bytes = await response.body();
      expect(bytes.length).toBeGreaterThan(0);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
