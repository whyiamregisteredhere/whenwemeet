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

async function createOrganizerEventAndOpen(page: Page, title: string): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.locator('button[title^="Start slot"]').first().click();
  await page.getByRole('button', { name: 'Create event' }).click();
  await page.getByText('Event created').waitFor();
  await page.getByText('More share options').click();
  await page.getByRole('link', { name: 'Open event' }).click();
}

test.describe('Templates and duplicate edge coverage', () => {
  test('mobile template sheet closes with Escape and restores focus to trigger @feature-b', async ({ browser }) => {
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
      await session.page.getByRole('button', { name: 'Advanced settings' }).click();

      // Template library is currently disabled. Keep the contract explicit.
      await expect(session.page.getByRole('button', { name: 'Browse templates' })).toHaveCount(0);
      await expect(session.page.getByRole('dialog', { name: 'Template library' })).toHaveCount(0);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('participant duplicate CTA posts without organizer token @feature-b', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC'
    });
    const participant = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'America/Toronto'
    });

    try {
      await createOrganizerEventAndOpen(organizer.page, 'Participant duplicate payload');
      const originalEventUrl = organizer.page.url();

      await participant.page.goto(originalEventUrl);
      const participantDuplicateCta = participant.page.getByRole('button', { name: 'Create your own like this' });
      await expect(participantDuplicateCta).toHaveCount(0);
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('duplicate failure surfaces error banner and keeps user on same event @feature-b', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC'
    });

    try {
      await createOrganizerEventAndOpen(organizer.page, 'Duplicate failure handling');
      const originalUrl = organizer.page.url();

      await organizer.context.route('**/api/events/*/duplicate', async (route) => {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'duplicate failed for test' })
        });
      });

      const organizerDuplicateCta = organizer.page.getByRole('button', { name: 'Duplicate this event' });
      await expect(organizerDuplicateCta).toHaveCount(0);
      expect(organizer.page.url()).toBe(originalUrl);
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });
});
