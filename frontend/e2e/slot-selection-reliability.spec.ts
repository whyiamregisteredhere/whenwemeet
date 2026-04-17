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
      viewport: { width: 1440, height: 1800 }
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
      await session.page.evaluate(() => {
        const first = document.querySelector<HTMLElement>('[data-slot-key$="__08:00"]');
        const third = document.querySelector<HTMLElement>('[data-slot-key$="__09:00"]');
        if (!first || !third) {
          throw new Error('Missing slot nodes for desktop drag');
        }
        const pointerId = 1;
        first.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId, pointerType: 'mouse', isPrimary: true }));
        third.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, cancelable: true, pointerId, pointerType: 'mouse', isPrimary: true }));
        third.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId, pointerType: 'mouse', isPrimary: true }));
      });

      await expect(selectedStarts).toHaveCount(3);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('desktop drag can expand, shrink, and expand again without corrupting selection @desktop', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC',
      viewport: { width: 1440, height: 1800 }
    });

    try {
      await session.page.goto('/');
      const selectedStarts = session.page.locator('[data-selected="true"]');
      await expect(selectedStarts).toHaveCount(0);

      const slot0800 = session.page.locator('[data-slot-key$="__08:00"]').first();
      const slot1300 = session.page.locator('[data-slot-key$="__13:00"]').first();
      const slot1000 = session.page.locator('[data-slot-key$="__10:00"]').first();
      const slot1200 = session.page.locator('[data-slot-key$="__12:00"]').first();
      await expect(slot0800).toBeVisible();
      await expect(slot1300).toBeVisible();

      await session.page.evaluate(() => {
        const start = document.querySelector<HTMLElement>('[data-slot-key$="__08:00"]');
        const far = document.querySelector<HTMLElement>('[data-slot-key$="__13:00"]');
        if (!start || !far) {
          throw new Error('Missing slot nodes for desktop drag reversal');
        }
        const pointerId = 2;
        start.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId, pointerType: 'mouse', isPrimary: true }));
        far.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, cancelable: true, pointerId, pointerType: 'mouse', isPrimary: true }));
      });
      await expect(selectedStarts).toHaveCount(11);

      await session.page.evaluate(() => {
        const mid = document.querySelector<HTMLElement>('[data-slot-key$="__10:00"]');
        if (!mid) {
          throw new Error('Missing mid slot node for desktop drag reversal');
        }
        mid.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, cancelable: true, pointerId: 2, pointerType: 'mouse', isPrimary: true }));
      });
      await expect(selectedStarts).toHaveCount(5);

      await session.page.evaluate(() => {
        const expand = document.querySelector<HTMLElement>('[data-slot-key$="__12:00"]');
        if (!expand) {
          throw new Error('Missing expand slot node for desktop drag reversal');
        }
        expand.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, cancelable: true, pointerId: 2, pointerType: 'mouse', isPrimary: true }));
        expand.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 2, pointerType: 'mouse', isPrimary: true }));
      });
      await expect(selectedStarts).toHaveCount(9);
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
