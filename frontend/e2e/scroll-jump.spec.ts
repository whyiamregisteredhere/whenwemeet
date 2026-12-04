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
      window.localStorage.setItem('whenwemeet_locale', 'en');
    } catch {
      // ignore local storage setup failures in tests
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

async function createEventAndGetUrl(page: Page, title: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.locator('button[title^="Start slot"]').first().click();
  await page.getByRole('button', { name: 'Create event' }).click();

  const openEventLink = page.getByRole('link', { name: 'Open event' });
  if (await openEventLink.count()) {
    await openEventLink.first().click();
    return page.url();
  }

  const savedEventOpenLink = page.getByRole('link', { name: 'Open' }).first();
  await expect(savedEventOpenLink).toBeVisible();
  await savedEventOpenLink.click();
  return page.url();
}

async function joinAsParticipant(page: Page, name: string): Promise<void> {
  await page.getByPlaceholder('Your name').fill(name);
}

function firstAvailabilitySlot(page: Page) {
  return page.locator('[data-testid="availability-grid-surface"] [role="grid"] button[data-row][data-col]').first();
}

function firstMobileAvailabilitySlot(page: Page) {
  return page
    .locator('[data-testid="availability-grid-surface"] button')
    .filter({ hasText: /\d{2}:\d{2}-\d{2}:\d{2}/ })
    .first();
}

test.describe('participant first vote does not cause scroll jump', () => {
  test('desktop web', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC'
    });
    const participant = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'America/Toronto'
    });
    const sessionsToClose = [organizer.context, participant.context];

    try {
      const eventURL = await createEventAndGetUrl(organizer.page, 'Scroll jump desktop');
      await participant.page.goto(eventURL);
      await joinAsParticipant(participant.page, 'ScrollTestDesktop');
      const voteRequests: string[] = [];
      participant.page.on('request', (request) => {
        if (request.method() === 'PUT' && /\/api\/events\/[^/]+\/participants\/[^/]+\/availability$/.test(new URL(request.url()).pathname)) {
          voteRequests.push(request.url());
        }
      });

      await participant.page.evaluate(() => window.scrollTo(0, 300));
      const scrollBefore = await participant.page.evaluate(() => window.scrollY);

      const firstSlot = firstMobileAvailabilitySlot(participant.page);
      await expect(firstSlot).toBeVisible();
      await firstSlot.click();
      await expect(firstSlot).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => voteRequests.length, { timeout: 5000 }).toBeGreaterThan(0);

      const scrollAfter = await participant.page.evaluate(() => window.scrollY);
      expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThan(10);
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });

  test('mobile phone', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC'
    });
    const participant = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'America/Toronto',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });
    const sessionsToClose = [organizer.context, participant.context];

    try {
      const eventURL = await createEventAndGetUrl(organizer.page, 'Scroll jump mobile');
      await participant.page.goto(eventURL);
      await joinAsParticipant(participant.page, 'ScrollTestMobile');
      const voteRequests: string[] = [];
      participant.page.on('request', (request) => {
        if (request.method() === 'PUT' && /\/api\/events\/[^/]+\/participants\/[^/]+\/availability$/.test(new URL(request.url()).pathname)) {
          voteRequests.push(request.url());
        }
      });

      await participant.page.evaluate(() => window.scrollTo(0, 420));
      const scrollBefore = await participant.page.evaluate(() => window.scrollY);

      const firstSlot = firstMobileAvailabilitySlot(participant.page);
      await expect(firstSlot).toBeVisible();
      await firstSlot.click();
      await expect(firstSlot).toContainText('Can make');
      await expect.poll(() => voteRequests.length, { timeout: 5000 }).toBeGreaterThan(0);

      const scrollAfter = await participant.page.evaluate(() => window.scrollY);
      expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThan(10);
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });
});
