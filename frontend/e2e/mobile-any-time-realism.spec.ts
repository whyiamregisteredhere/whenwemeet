import type { Browser, BrowserContext, BrowserContextOptions, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

async function createMobileSession(
  browser: Browser,
  api: MockApiServer,
  options: Partial<BrowserContextOptions> = {}
): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId: 'UTC',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    ...options
  });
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

test.describe('Mobile any-time realism', () => {
  test('mobile organizer can create an any-time event without opening the specific-time grid', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createMobileSession(browser, api);
    let createPayload: Record<string, unknown> | null = null;

    await session.page.route('**/api/events', async (route) => {
      if (route.request().method() === 'POST') {
        createPayload = route.request().postDataJSON() as Record<string, unknown>;
      }
      await route.fallback();
    });

    try {
      await session.page.goto('/');
      await session.page.getByLabel('Title').fill('Mobile any-time quick create');

      await expect(session.page.getByTestId('mobile-any-time-summary-card')).toBeVisible();
      await expect(session.page.getByTestId('mobile-any-time-summary-card')).toContainText('Create now to let people choose any start time');
      await expect(session.page.getByTestId('proposed-slots-grid-panel')).toHaveCount(0);

      const createResponsePromise = session.page.waitForResponse(
        (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
      );
      await session.page.getByRole('button', { name: 'Create event' }).click();
      const response = await createResponsePromise;
      expect(response.status()).toBe(201);

      expect(createPayload?.any_time).toBe(true);
      expect(Array.isArray(createPayload?.proposed_slots) ? createPayload?.proposed_slots : []).toEqual([]);
      await expect(session.page.getByRole('heading', { name: 'Event ready' })).toBeVisible();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('mobile organizer can expand into specific-time selection when any-time is too broad', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createMobileSession(browser, api);
    let createPayload: Record<string, unknown> | null = null;

    await session.page.route('**/api/events', async (route) => {
      if (route.request().method() === 'POST') {
        createPayload = route.request().postDataJSON() as Record<string, unknown>;
      }
      await route.fallback();
    });

    try {
      await session.page.goto('/');
      await session.page.getByLabel('Title').fill('Mobile specific-time create');

      await session.page.getByRole('button', { name: 'Pick specific times instead' }).click();
      await expect(session.page.getByTestId('proposed-slots-grid-panel')).toBeVisible();

      const firstSlot = session.page.locator('[data-testid="proposed-slots-grid-panel"] button[title^="Start slot"]').first();
      await firstSlot.click();

      const createResponsePromise = session.page.waitForResponse(
        (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
      );
      await session.page.getByRole('button', { name: 'Create event' }).click();
      const response = await createResponsePromise;
      expect(response.status()).toBe(201);

      expect(createPayload?.any_time).toBe(false);
      expect(Array.isArray(createPayload?.proposed_slots)).toBe(true);
      expect((createPayload?.proposed_slots as unknown[]).length).toBeGreaterThan(0);
      await expect(session.page.getByRole('heading', { name: 'Event ready' })).toBeVisible();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
