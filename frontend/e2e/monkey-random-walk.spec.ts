import type { Browser, BrowserContext, BrowserContextOptions, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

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

// A monkey never waits for a control: an action on a covered or disabled element fails
// fast instead of spending the test's time budget on retries.
const ACTION_TIMEOUT_MS = 300;

async function monkeyWalk(page: Page, seed: number, steps: number): Promise<void> {
  const random = seededRandom(seed);
  for (let i = 0; i < steps; i += 1) {
    const action = random();
    if (action < 0.35) {
      const fields = page.locator(
        'input[type="text"], input[type="search"], input:not([type]), textarea'
      );
      const count = await fields.count();
      if (count > 0) {
        const idx = Math.floor(random() * count);
        const target = fields.nth(idx);
        if (await target.isVisible().catch(() => false)) {
          const value = `monkey-${seed}-${i}`;
          await target.fill(value, { timeout: ACTION_TIMEOUT_MS }).catch(() => undefined);
        }
      }
      continue;
    }
    if (action < 0.55) {
      const selects = page.locator('select');
      const count = await selects.count();
      if (count > 0) {
        const idx = Math.floor(random() * count);
        const select = selects.nth(idx);
        if (await select.isVisible().catch(() => false)) {
          const optionValues = await select.locator('option').evaluateAll((options) =>
            options.map((option) => (option as HTMLOptionElement).value).filter((value) => value !== '')
          );
          if (optionValues.length > 0) {
            const nextValue = optionValues[Math.floor(random() * optionValues.length)];
            await select.selectOption(nextValue, { timeout: ACTION_TIMEOUT_MS }).catch(() => undefined);
          }
        }
      }
      continue;
    }

    const clickables = page.locator('button, summary, a, [role="button"], [role="tab"]');
    const count = await clickables.count();
    if (count === 0) {
      continue;
    }
    const idx = Math.floor(random() * count);
    const target = clickables.nth(idx);

    if (!(await target.isVisible().catch(() => false))) {
      continue;
    }

    const href = await target.getAttribute('href', { timeout: ACTION_TIMEOUT_MS }).catch(() => null);
    if (href && (href.startsWith('mailto:') || href.startsWith('http'))) {
      continue;
    }

    await target
      .click({
        timeout: ACTION_TIMEOUT_MS
      })
      .catch(() => undefined);
  }
}

test.describe('Monkey random walk reliability', () => {
  test('desktop random walk should not throw runtime errors @monkey', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC'
    });
    const pageErrors: string[] = [];
    const requestFailures: string[] = [];

    session.page.on('pageerror', (error) => pageErrors.push(error.message));
    session.page.on('requestfailed', (request) => {
      const url = request.url();
      if (url.includes('/api/') || url.includes('/e/') || url.includes('/s/')) {
        requestFailures.push(`${request.method()} ${url}`);
      }
    });

    try {
      await session.page.goto('/');
      await monkeyWalk(session.page, 20260309, 140);
      await expect(session.page.locator('main')).toBeVisible();
      expect(pageErrors).toEqual([]);
      expect(requestFailures).toEqual([]);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('mobile random walk should not throw runtime errors @monkey @mobile', async ({ browser }) => {
    const api = new MockApiServer();
    const isFirefox = browser.browserType().name() === 'firefox';
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC',
      viewport: { width: 390, height: 844 },
      isMobile: isFirefox ? undefined : true,
      hasTouch: true
    });
    const pageErrors: string[] = [];
    const requestFailures: string[] = [];

    session.page.on('pageerror', (error) => pageErrors.push(error.message));
    session.page.on('requestfailed', (request) => {
      const url = request.url();
      if (url.includes('/api/') || url.includes('/e/') || url.includes('/s/')) {
        requestFailures.push(`${request.method()} ${url}`);
      }
    });

    try {
      await session.page.goto('/');
      await monkeyWalk(session.page, 20260310, 120);
      await expect(session.page.locator('main')).toBeVisible();
      expect(pageErrors).toEqual([]);
      expect(requestFailures).toEqual([]);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
