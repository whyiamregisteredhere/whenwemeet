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

test.describe('Dialog accessibility behavior', () => {
  test('share sheet closes with Escape and returns focus to trigger @feature-j', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC'
    });

    try {
      await createOrganizerEventAndOpen(session.page, 'Share focus return');
      const shareButton = session.page.getByRole('button', { name: 'Share event' });
      await shareButton.focus();
      await expect(shareButton).toBeFocused();

      await shareButton.click();
      await expect(session.page.getByRole('dialog', { name: 'Share event' })).toBeVisible();
      await session.page.keyboard.press('Escape');

      await expect(session.page.getByRole('dialog', { name: 'Share event' })).toHaveCount(0);
      await expect(shareButton).toBeFocused();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('share sheet toggles aria-hidden on background header content @feature-j', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC'
    });

    try {
      await createOrganizerEventAndOpen(session.page, 'Share aria-hidden');
      const eventHeader = session.page.locator('header').first();
      await expect(eventHeader).not.toHaveAttribute('aria-hidden', 'true');

      await session.page.getByRole('button', { name: 'Share event' }).click();
      await expect(session.page.getByRole('dialog', { name: 'Share event' })).toBeVisible();
      await expect(eventHeader).toHaveAttribute('aria-hidden', 'true');

      await session.page.keyboard.press('Escape');
      await expect(session.page.getByRole('dialog', { name: 'Share event' })).toHaveCount(0);
      await expect(eventHeader).not.toHaveAttribute('aria-hidden', 'true');
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('mobile template sheet toggles aria-hidden on create form and restores after close @feature-j', async ({ browser }) => {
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

      const titleInput = session.page.getByLabel('Title');
      const form = titleInput.locator('xpath=ancestor::form[1]');
      await expect(form).not.toHaveAttribute('aria-hidden', 'true');

      await session.page.getByRole('button', { name: 'Browse templates' }).click();
      await expect(session.page.getByRole('dialog', { name: 'Template library' })).toBeVisible();
      await expect(form).toHaveAttribute('aria-hidden', 'true');

      await session.page.keyboard.press('Escape');
      await expect(session.page.getByRole('dialog', { name: 'Template library' })).toHaveCount(0);
      await expect(form).not.toHaveAttribute('aria-hidden', 'true');
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
