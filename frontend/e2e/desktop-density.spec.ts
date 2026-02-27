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
    viewport: { width: 1440, height: 960 }
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('when2plan_locale', 'en');
    } catch {
      // ignore local storage setup in tests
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

test.describe('Desktop density layout', () => {
  test('create page keeps details and availability side-by-side on desktop @desktop', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, 'UTC');

    try {
      await session.page.goto('/');
      await assertNoHorizontalOverflow(session.page);

      const main = session.page.getByTestId('create-details-main');
      const rail = session.page.getByTestId('create-availability-main');
      await expect(main).toBeVisible();
      await expect(rail).toBeVisible();

      const mainBox = await main.boundingBox();
      const railBox = await rail.boundingBox();
      if (!mainBox || !railBox) {
        throw new Error('Missing create desktop layout bounds');
      }

      expect(railBox.x).toBeGreaterThan(mainBox.x + mainBox.width - 24);
      expect(Math.abs(railBox.y - mainBox.y)).toBeLessThan(48);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('organizer page keeps share and advanced tools side-by-side on desktop @desktop', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Desktop organizer density');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();
      await assertNoHorizontalOverflow(organizer.page);

      const sharePanel = organizer.page.getByTestId('organizer-share-panel');
      const advancedPanel = organizer.page.getByTestId('organizer-advanced-panel');
      await expect(sharePanel).toBeVisible();
      await expect(advancedPanel).toBeVisible();

      const shareBox = await sharePanel.boundingBox();
      const advancedBox = await advancedPanel.boundingBox();
      if (!shareBox || !advancedBox) {
        throw new Error('Missing organizer desktop panel bounds');
      }

      expect(advancedBox.x).toBeGreaterThan(shareBox.x + shareBox.width - 24);
      expect(Math.abs(advancedBox.y - shareBox.y)).toBeLessThan(48);
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });
});
