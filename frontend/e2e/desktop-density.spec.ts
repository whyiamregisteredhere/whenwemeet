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

  test('board layout gives one-time grid most of the center width on desktop @desktop', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, 'UTC');

    try {
      await session.page.goto('/');
      await session.page.getByRole('button', { name: 'One-time' }).click();
      await assertNoHorizontalOverflow(session.page);

      const availabilityMain = session.page.getByTestId('create-availability-main');
      const gridPanel = session.page.getByTestId('proposed-slots-grid-panel');
      await expect(availabilityMain).toBeVisible();
      await expect(gridPanel).toBeVisible();

      const availabilityBox = await availabilityMain.boundingBox();
      const gridBox = await gridPanel.boundingBox();
      if (!availabilityBox || !gridBox) {
        throw new Error('Missing board layout bounds');
      }

      expect(gridBox.width).toBeGreaterThan(availabilityBox.width * 0.88);
      const gridOverflowY = await gridPanel.evaluate((element) => getComputedStyle(element).overflowY);
      expect(gridOverflowY).toBe('visible');
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('board left rail keeps event-type buttons fitting across all supported locales @desktop', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, 'UTC');
    const locales = ['en', 'uk', 'es', 'hi', 'fr', 'de', 'pt-BR', 'pl', 'zh-Hans'];

    try {
      await session.page.goto('/');
      for (const locale of locales) {
        await session.page.evaluate((nextLocale) => {
          window.localStorage.setItem('when2plan_locale', nextLocale);
        }, locale);
        await session.page.reload();
        await assertNoHorizontalOverflow(session.page);

        const recurringButton = session.page.getByTestId('event-type-recurring-btn');
        const oneTimeButton = session.page.getByTestId('event-type-one-time-btn');
        const detailsPanel = session.page.getByTestId('create-details-main');
        await expect(recurringButton).toBeVisible();
        await expect(oneTimeButton).toBeVisible();
        await expect(detailsPanel).toBeVisible();

        const recurringFits = await recurringButton.evaluate((element) => element.scrollWidth <= element.clientWidth + 1);
        const oneTimeFits = await oneTimeButton.evaluate((element) => element.scrollWidth <= element.clientWidth + 1);
        expect(recurringFits).toBeTruthy();
        expect(oneTimeFits).toBeTruthy();

        const detailsBox = await detailsPanel.boundingBox();
        if (!detailsBox) {
          throw new Error(`Missing details panel bounds for locale ${locale}`);
        }
        expect(detailsBox.width).toBeGreaterThan(340);
      }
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
      const advancedPanelCount = await advancedPanel.count();
      const shareBox = await sharePanel.boundingBox();
      if (!shareBox) {
        throw new Error('Missing organizer share panel bounds');
      }

      if (advancedPanelCount > 0) {
        await expect(advancedPanel).toBeVisible();
        const advancedBox = await advancedPanel.boundingBox();
        if (!advancedBox) {
          throw new Error('Missing organizer advanced panel bounds');
        }
        expect(advancedBox.x).toBeGreaterThan(shareBox.x + shareBox.width - 24);
        expect(Math.abs(advancedBox.y - shareBox.y)).toBeLessThan(48);
      } else {
        expect(shareBox.width).toBeGreaterThan(420);
      }
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });
});
