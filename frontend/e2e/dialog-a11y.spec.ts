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
  const openEventLink = page.getByRole('link', { name: 'Open event' });
  const savedEventOpenLink = page.getByRole('link', { name: 'Open' }).first();

  if (await openEventLink.count()) {
    await openEventLink.first().click();
    return;
  }

  await expect(savedEventOpenLink).toBeVisible();
  await savedEventOpenLink.click();
}

async function createEvent(page: Page, title: string): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.locator('button[title^="Start slot"]').first().click();
  await page.getByRole('button', { name: 'Create event' }).click();
}

test.describe('Dialog accessibility behavior', () => {
  test('created QR dialog closes with Escape and returns focus to trigger @feature-j', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC'
    });

    try {
      await createEvent(session.page, 'QR focus return');
      await session.page.getByText('More share options').click();
      const qrButton = session.page.getByRole('button', { name: 'QR code' });
      await qrButton.focus();

      await qrButton.click();
      await expect(session.page.getByRole('dialog', { name: 'Event QR code' })).toBeVisible();
      await session.page.keyboard.press('Escape');

      await expect(session.page.getByRole('dialog', { name: 'Event QR code' })).toHaveCount(0);
      await expect
        .poll(() =>
          session.page.evaluate(() => {
            const active = document.activeElement as HTMLElement | null;
            return active?.closest('details')?.textContent || '';
          })
        )
        .toContain('More share options');
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('created QR dialog locks page scroll and restores it on close @feature-j', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC'
    });

    try {
      await createEvent(session.page, 'QR aria-hidden');
      await expect.poll(() => session.page.evaluate(() => document.body.style.overflow)).toBe('');

      await session.page.getByText('More share options').click();
      await session.page.getByRole('button', { name: 'QR code' }).click();
      await expect(session.page.getByRole('dialog', { name: 'Event QR code' })).toBeVisible();
      await expect.poll(() => session.page.evaluate(() => document.body.style.overflow)).toBe('hidden');

      await session.page.keyboard.press('Escape');
      await expect(session.page.getByRole('dialog', { name: 'Event QR code' })).toHaveCount(0);
      await expect.poll(() => session.page.evaluate(() => document.body.style.overflow)).toBe('');
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('mobile timezone picker toggles aria-hidden on create form and restores after close @feature-j', async ({ browser }) => {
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

      const titleInput = session.page.getByLabel('Title');
      const form = titleInput.locator('xpath=ancestor::form[1]');
      const timezoneTrigger = session.page.locator('button[aria-haspopup="dialog"]').filter({ hasText: 'UTC' }).first();
      await expect(form).not.toHaveAttribute('aria-hidden', 'true');
      await expect(timezoneTrigger).not.toHaveAttribute('aria-hidden', 'true');

      await timezoneTrigger.click();
      await expect(session.page.getByRole('dialog', { name: 'Select timezone' })).toBeVisible();
      await expect(timezoneTrigger).toHaveAttribute('aria-hidden', 'true');

      await session.page.keyboard.press('Escape');
      await expect(session.page.getByRole('dialog', { name: 'Select timezone' })).toHaveCount(0);
      await expect(form).not.toHaveAttribute('aria-hidden', 'true');
      await expect(timezoneTrigger).not.toHaveAttribute('aria-hidden', 'true');
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
