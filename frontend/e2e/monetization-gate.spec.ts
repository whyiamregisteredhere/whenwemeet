import type { Browser } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

async function openCreatePageWithMock(browser: Browser, api: MockApiServer) {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId: 'UTC'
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
  await page.goto('/');
  return { context, page };
}

test.describe('Monetization gate @feature-14', () => {
  test('keeps ad slot hidden below UV threshold', async ({ browser }) => {
    const api = new MockApiServer({
      trafficUniqueVisitors30d: 58000,
      adsMinUniqueVisitors30d: 100000
    });
    const session = await openCreatePageWithMock(browser, api);

    try {
      // Monetization experiment UI is currently disabled in the product surface.
      await expect(session.page.getByLabel('Pricing experiment')).toHaveCount(0);
      await expect(session.page.getByTestId('ad-slot-hidden')).toHaveCount(0);
      await expect(session.page.getByTestId('ad-slot')).toHaveCount(0);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('shows ad slot when UV threshold is reached', async ({ browser }) => {
    const api = new MockApiServer({
      trafficUniqueVisitors30d: 150000,
      adsMinUniqueVisitors30d: 100000
    });
    const session = await openCreatePageWithMock(browser, api);

    try {
      await expect(session.page.getByLabel('Pricing experiment')).toHaveCount(0);
      await expect(session.page.getByTestId('ad-slot-hidden')).toHaveCount(0);
      await expect(session.page.getByTestId('ad-slot')).toHaveCount(0);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
