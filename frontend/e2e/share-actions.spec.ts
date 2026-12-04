import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

async function createSession(browser: Browser, api: MockApiServer, timezoneId: string): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId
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

async function createOrganizerEventAndOpen(page: Page, title: string): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.locator('button[title^="Start slot"]').first().click();
  await page.getByRole('button', { name: 'Create event' }).click();

  const openEventLink = page.getByRole('link', { name: 'Open event' });
  if (await openEventLink.count()) {
    await openEventLink.first().click();
    return;
  }

  const savedEventOpenLink = page.getByRole('link', { name: 'Open' }).first();
  await expect(savedEventOpenLink).toBeVisible();
  await savedEventOpenLink.click();
}

async function expectSharePanel(page: Page): Promise<void> {
  await expect(page.getByTestId('organizer-share-panel')).toBeVisible();
}

async function openMoreShareOptions(page: Page): Promise<void> {
  await page.getByTestId('organizer-share-panel').locator('summary', { hasText: 'More share options' }).click();
  await expect(page.getByRole('link', { name: 'Email' })).toBeVisible();
}

test.describe('Share action coverage', () => {
  test('copy link action writes share URL to clipboard @feature-c', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, 'UTC');

    try {
      await createOrganizerEventAndOpen(session.page, 'Copy link action');
      await session.page.evaluate(() => {
        (window as unknown as { __copiedShareUrls: string[] }).__copiedShareUrls = [];
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async (text: string) => {
              (window as unknown as { __copiedShareUrls: string[] }).__copiedShareUrls.push(text);
            }
          }
        });
      });

      await expectSharePanel(session.page);
      await session.page.getByTestId('organizer-share-panel').getByRole('button', { name: 'Copy link' }).click();

      const copied = await session.page.evaluate(() => (window as unknown as { __copiedShareUrls: string[] }).__copiedShareUrls || []);
      expect(copied.length).toBe(1);
      expect(copied[0]).toContain('/s/');
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('share action falls back to copy when native share rejects @feature-c', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, 'UTC');

    try {
      await createOrganizerEventAndOpen(session.page, 'Share fallback action');
      await session.page.evaluate(() => {
        (window as unknown as { __shareCalls: number; __copiedShareUrls: string[] }).__shareCalls = 0;
        (window as unknown as { __shareCalls: number; __copiedShareUrls: string[] }).__copiedShareUrls = [];
        Object.defineProperty(navigator, 'share', {
          configurable: true,
          value: async () => {
            (window as unknown as { __shareCalls: number }).__shareCalls += 1;
            throw new Error('share-cancelled');
          }
        });
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async (text: string) => {
              (window as unknown as { __copiedShareUrls: string[] }).__copiedShareUrls.push(text);
            }
          }
        });
      });

      await expectSharePanel(session.page);
      await session.page.getByRole('button', { name: 'Share' }).click();

      const stats = await session.page.evaluate(() => ({
        shareCalls: (window as unknown as { __shareCalls: number }).__shareCalls || 0,
        copied: (window as unknown as { __copiedShareUrls: string[] }).__copiedShareUrls || []
      }));
      expect(stats.shareCalls).toBe(1);
      expect(stats.copied.length).toBe(1);
      expect(stats.copied[0]).toContain('/s/');
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('email share button contains encoded subject and /s share url @feature-c', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, 'UTC');

    try {
      await createOrganizerEventAndOpen(session.page, 'Email share action');
      await expectSharePanel(session.page);
      await openMoreShareOptions(session.page);

      const emailLink = session.page.getByRole('link', { name: 'Email' });
      const href = (await emailLink.getAttribute('href')) || '';
      expect(href.startsWith('mailto:?subject=')).toBe(true);
      const decoded = decodeURIComponent(href);
      expect(decoded).toContain('Availability event: Email share action');
      expect(decoded).toContain('/s/');
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('qr code action opens and closes QR modal cleanly @feature-c', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, 'UTC');

    try {
      await createOrganizerEventAndOpen(session.page, 'QR action');
      await expectSharePanel(session.page);
      await openMoreShareOptions(session.page);
      await session.page.getByRole('button', { name: 'QR code' }).click();

      const qrDialog = session.page.getByRole('dialog', { name: 'Event QR code' });
      await expect(qrDialog).toBeVisible();
      await expect(session.page.getByText('Scan to join')).toBeVisible();

      await qrDialog.getByRole('button', { name: 'Close' }).click();
      await expect(qrDialog).toHaveCount(0);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
