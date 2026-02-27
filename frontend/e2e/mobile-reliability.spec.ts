import type { Browser, BrowserContext, BrowserContextOptions, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

async function createSession(
  browser: Browser,
  api: MockApiServer,
  options: BrowserContextOptions
): Promise<Session> {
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

function readSelectedStartsCount(text: string | null): number {
  const match = text?.match(/(\d+)/);
  return match ? Number.parseInt(match[1], 10) : 0;
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 2);
}

test.describe('Mobile reliability coverage', () => {
  test('touch-scroll gesture over advanced grid does not accidentally paint slots @mobile', async ({ browser }) => {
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
      await session.page.getByLabel('Title').fill('Touch scroll should not paint');
      await session.page.getByRole('button', { name: 'Continue to availability' }).click();

      const selectedStarts = session.page.getByText(/Selected starts:\s*\d+/).first();
      await expect(selectedStarts).toBeVisible();
      expect(readSelectedStartsCount(await selectedStarts.textContent())).toBe(0);

      await session.page.getByRole('button', { name: 'Switch to advanced mode' }).click();
      const gridPanel = session.page.getByTestId('proposed-slots-grid-panel');
      await expect(gridPanel).toBeVisible();
      await gridPanel.scrollIntoViewIfNeeded();
      await expect(session.page.locator('[data-testid="proposed-slots-grid-panel"] button[title^="Start slot"]').first()).toBeVisible();

      await session.page.evaluate(() => {
        const slot = document.querySelector<HTMLButtonElement>('[data-testid="proposed-slots-grid-panel"] button[title^="Start slot"]');
        if (!slot) {
          throw new Error('Missing first start slot button');
        }
        const rect = slot.getBoundingClientRect();
        const base = {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
          pointerType: 'touch',
          isPrimary: true,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2
        };
        slot.dispatchEvent(new PointerEvent('pointerdown', base));
        slot.dispatchEvent(new PointerEvent('pointermove', { ...base, clientY: base.clientY + 80 }));
        slot.dispatchEvent(new PointerEvent('pointerup', { ...base, clientY: base.clientY + 80 }));
      });

      expect(readSelectedStartsCount(await selectedStarts.textContent())).toBe(0);

      const firstSlot = session.page.locator('[data-testid="proposed-slots-grid-panel"] button[title^="Start slot"]').first();
      const box = await firstSlot.boundingBox();
      if (!box) {
        throw new Error('Missing first slot bounds');
      }
      await session.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      expect(readSelectedStartsCount(await selectedStarts.textContent())).toBeGreaterThan(0);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('320px viewport has no horizontal overflow and primary actions stay operable', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC',
      viewport: { width: 320, height: 740 },
      isMobile: true,
      hasTouch: true
    });

    try {
      await organizer.page.goto('/');
      await assertNoHorizontalOverflow(organizer.page);

      await organizer.page.getByLabel('Title').fill('320px action reliability');
      await organizer.page.getByRole('button', { name: 'Continue to availability' }).click();
      await organizer.page.getByRole('button', { name: 'Add block' }).click();
      await organizer.page.getByRole('button', { name: 'Continue to share' }).click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();

      await expect(organizer.page.getByRole('heading', { name: 'Event ready' })).toBeVisible();
      await assertNoHorizontalOverflow(organizer.page);

      await organizer.page.getByRole('link', { name: 'Open event' }).click();
      await expect(organizer.page.getByRole('heading', { name: '320px action reliability' })).toBeVisible();
      await assertNoHorizontalOverflow(organizer.page);

      const shareButton = organizer.page.getByRole('button', { name: 'Share event' });
      await expect(shareButton).toBeVisible();
      await shareButton.click();
      const shareDialog = organizer.page.getByRole('dialog', { name: 'Share event' });
      await expect(shareDialog).toBeVisible();
      await shareDialog.getByRole('button', { name: 'Close' }).click();
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('iPhone share sheet action is inside viewport and clickable (safe-area guard) @ios', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1'
    });

    try {
      await session.page.goto('/');
      await session.page.getByLabel('Title').fill('iOS safe-area sheet');
      await session.page.getByRole('button', { name: 'Continue to availability' }).click();
      await session.page.getByRole('button', { name: 'Add block' }).click();
      await session.page.getByRole('button', { name: 'Continue to share' }).click();
      await session.page.getByRole('button', { name: 'Create event' }).click();
      await session.page.getByRole('link', { name: 'Open event' }).click();

      await session.page.getByRole('button', { name: 'Share event' }).click();
      const copyLink = session.page.getByRole('button', { name: 'Copy link' });
      await expect(copyLink).toBeVisible();

      const box = await copyLink.boundingBox();
      if (!box) {
        throw new Error('Copy link button has no bounding box');
      }
      expect(box.y + box.height).toBeLessThanOrEqual(844);

      await copyLink.click();
      await expect(session.page.getByRole('dialog', { name: 'Share event' })).toHaveCount(0);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
