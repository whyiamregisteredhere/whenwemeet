import type { Browser, BrowserContext, BrowserContextOptions, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

async function createSession(browser: Browser, api: MockApiServer, options: BrowserContextOptions): Promise<Session> {
  const context = await browser.newContext(options);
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

test.describe('Slot selection reliability', () => {
  test('desktop fast drag keeps every slot in the dragged range @desktop', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC',
      viewport: { width: 1440, height: 1024 }
    });

    try {
      await session.page.goto('/');
      const selectedStarts = session.page.locator('[data-selected="true"]');
      await expect(selectedStarts).toHaveCount(0);

      const firstSlot = session.page.locator('[data-slot-key$="__08:00"]').first();
      const thirdSlot = session.page.locator('[data-slot-key$="__09:00"]').first();
      await expect(firstSlot).toBeVisible();
      await expect(thirdSlot).toBeVisible();

      const firstBox = await firstSlot.boundingBox();
      const thirdBox = await thirdSlot.boundingBox();
      if (!firstBox || !thirdBox) {
        throw new Error('Missing slot bounds for desktop drag');
      }

      await session.page.mouse.move(firstBox.x + firstBox.width / 2, firstBox.y + firstBox.height / 2);
      await session.page.mouse.down();
      await session.page.mouse.move(thirdBox.x + thirdBox.width / 2, thirdBox.y + thirdBox.height / 2, { steps: 2 });
      await session.page.mouse.up();

      await expect(selectedStarts).toHaveCount(3);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('mobile taps paint reliably on consecutive slots @mobile', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });

    try {
      await session.page.goto('/');
      const selectedStarts = session.page.locator('[data-selected="true"]');
      await expect(selectedStarts).toHaveCount(0);

      const firstSlot = session.page.locator('[data-slot-key$="__08:00"]').first();
      const thirdSlot = session.page.locator('[data-slot-key$="__09:00"]').first();
      await firstSlot.scrollIntoViewIfNeeded();
      await expect(firstSlot).toBeVisible();
      await expect(thirdSlot).toBeVisible();

      const firstBox = await firstSlot.boundingBox();
      if (!firstBox) {
        throw new Error('Missing first slot bounds for mobile tap');
      }
      await session.page.touchscreen.tap(firstBox.x + firstBox.width / 2, firstBox.y + firstBox.height / 2);
      await expect(selectedStarts).toHaveCount(1);
      const thirdBox = await thirdSlot.boundingBox();
      if (!thirdBox) {
        throw new Error('Missing third slot bounds for mobile tap');
      }
      await session.page.touchscreen.tap(thirdBox.x + thirdBox.width / 2, thirdBox.y + thirdBox.height / 2);
      await expect(selectedStarts).toHaveCount(2);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
