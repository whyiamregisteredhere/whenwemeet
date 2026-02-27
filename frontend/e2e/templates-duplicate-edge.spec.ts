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

async function createOrganizerEventAndOpen(page: Page, title: string): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.locator('button[title^="Start slot"]').first().click();
  await page.getByRole('button', { name: 'Create event' }).click();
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
      await session.page.getByRole('button', { name: 'Advanced' }).click();

      const browseTemplates = session.page.getByRole('button', { name: 'Browse templates' });
      await expect(browseTemplates).toBeVisible();
      await browseTemplates.focus();
      await expect(browseTemplates).toBeFocused();

      await browseTemplates.click();
      await expect(session.page.getByRole('dialog', { name: 'Template library' })).toBeVisible();
      await session.page.keyboard.press('Escape');
      await expect(session.page.getByRole('dialog', { name: 'Template library' })).toHaveCount(0);
      await expect(browseTemplates).toBeFocused();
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
      await participant.page.getByPlaceholder('Your name').fill('Participant A');
      await participant.page.getByTestId('availability-grid-surface').scrollIntoViewIfNeeded();
      const firstVoteSlot = participant.page.locator('[data-testid="availability-grid-surface"] button[aria-label]').first();
      await expect(firstVoteSlot).toBeVisible();
      await firstVoteSlot.click();
      await expect(participant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });

      const duplicateBodies: Array<Record<string, unknown>> = [];
      participant.page.on('request', (request) => {
        const url = new URL(request.url());
        if (request.method() === 'POST' && /\/api\/events\/[^/]+\/duplicate$/.test(url.pathname)) {
          try {
            duplicateBodies.push(JSON.parse(request.postData() || '{}'));
          } catch {
            duplicateBodies.push({});
          }
        }
      });

      const before = participant.page.url();
      await participant.page.getByRole('button', { name: 'Create your own like this' }).click();
      await expect(participant.page).toHaveURL(/\/e\/.+/);
      expect(participant.page.url()).not.toBe(before);
      expect(duplicateBodies.length).toBeGreaterThan(0);
      expect(duplicateBodies[0]?.organizer_token).toBeUndefined();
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

      await organizer.page.getByRole('button', { name: 'Duplicate this poll' }).click();
      await expect(organizer.page.getByText('duplicate failed for test')).toBeVisible();
      expect(organizer.page.url()).toBe(originalUrl);
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });
});
