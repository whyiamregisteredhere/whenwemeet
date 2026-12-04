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
      window.localStorage.setItem('whenwemeet_locale', 'en');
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

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 2);
}

async function createEventAndGetSlug(page: Page, title: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  const switchToSpecificTimes = page.getByRole('button', { name: 'Pick specific times instead' });
  if (await switchToSpecificTimes.isVisible().catch(() => false)) {
    await switchToSpecificTimes.click();
  }
  await page.locator('button[title^="Start slot"]').first().click();
  const createResponsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
  );
  await page.getByRole('button', { name: 'Create event' }).click();
  const response = await createResponsePromise;
  expect(response.status()).toBe(201);
  const payload = (await response.json()) as { slug: string };
  return payload.slug;
}

test.describe('Mobile reliability coverage', () => {
  test('grid stays operable after scrolling into the advanced panel on mobile @mobile', async ({ browser }) => {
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
      await session.page.getByRole('button', { name: 'Pick specific times instead' }).click();

      const gridPanel = session.page.getByTestId('proposed-slots-grid-panel');
      await expect(gridPanel).toBeVisible();
      await gridPanel.scrollIntoViewIfNeeded();
      const firstSlot = session.page.locator('[data-testid="proposed-slots-grid-panel"] button[title^="Start slot"]').first();
      await expect(firstSlot).toBeVisible();
      await gridPanel.evaluate((panel) => {
        panel.scrollTop = 240;
      });

      await firstSlot.click();
      const afterFirstTap = await firstSlot.getAttribute('data-selected');
      expect(afterFirstTap).toBeTruthy();
      await firstSlot.click();
      await expect(firstSlot).not.toHaveAttribute('data-selected', afterFirstTap ?? 'false');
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

      const slug = await createEventAndGetSlug(organizer.page, '320px action reliability');

      await expect(organizer.page.getByRole('heading', { name: 'Event ready' })).toBeVisible();
      await assertNoHorizontalOverflow(organizer.page);

      await organizer.page.goto(`/e/${slug}`);
      await expect(organizer.page.getByRole('heading', { name: '320px action reliability' })).toBeVisible();
      await assertNoHorizontalOverflow(organizer.page);

      const shareButton = organizer.page.getByTestId('organizer-share-panel').getByRole('button', { name: /Copy link|Share|Share event/i }).first();
      await expect(shareButton).toBeVisible();
      await expect(shareButton).toBeEnabled();
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('mobile create and event pages stay width-clamped across portrait and landscape rotation', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });

    try {
      await organizer.page.goto('/');
      await expect(organizer.page.getByRole('button', { name: 'Create event' })).toBeVisible();
      await assertNoHorizontalOverflow(organizer.page);

      await organizer.page.setViewportSize({ width: 844, height: 390 });
      await expect(organizer.page.getByRole('button', { name: 'Create event' })).toBeVisible();
      await assertNoHorizontalOverflow(organizer.page);

      await organizer.page.setViewportSize({ width: 390, height: 844 });
      await expect(organizer.page.getByRole('button', { name: 'Create event' })).toBeVisible();
      await assertNoHorizontalOverflow(organizer.page);

      const slug = await createEventAndGetSlug(organizer.page, 'Rotation width clamp');
      await organizer.page.goto(`/e/${slug}`);
      await expect(organizer.page.getByRole('heading', { name: 'Rotation width clamp' })).toBeVisible();
      await assertNoHorizontalOverflow(organizer.page);

      await organizer.page.setViewportSize({ width: 844, height: 390 });
      await expect(organizer.page.getByRole('heading', { name: 'Rotation width clamp' })).toBeVisible();
      await assertNoHorizontalOverflow(organizer.page);

      await organizer.page.setViewportSize({ width: 390, height: 844 });
      await expect(organizer.page.getByRole('heading', { name: 'Rotation width clamp' })).toBeVisible();
      await assertNoHorizontalOverflow(organizer.page);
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
      const slug = await createEventAndGetSlug(session.page, 'iOS safe-area sheet');
      await session.page.goto(`/e/${slug}`);

      const sharePanel = session.page.getByTestId('organizer-share-panel');
      await sharePanel.scrollIntoViewIfNeeded();
      const copyLink = sharePanel.getByRole('button', { name: 'Copy link' }).first();
      await expect(copyLink).toBeVisible();

      const box = await copyLink.boundingBox();
      if (!box) {
        throw new Error('Copy link button has no bounding box');
      }
      expect(box.y + box.height).toBeLessThanOrEqual(844);

      await copyLink.click();
      await expect(copyLink).toBeVisible();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
