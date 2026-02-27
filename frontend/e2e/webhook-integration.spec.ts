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

test.describe('Webhook integration flow @feature-12', () => {
  test('saves webhook and records poll lifecycle deliveries', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Webhook integration poll');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      await expect(organizer.page.getByText('Integrations')).toBeVisible();
      await organizer.page.getByLabel('Webhook URL').fill('https://example.com/webhook');
      await organizer.page.getByRole('button', { name: 'Save webhook' }).click();
      await organizer.page.getByRole('button', { name: 'Send test' }).click();
      await expect(organizer.page.getByText(/Deliveries:\s*1/)).toBeVisible();

      await organizer.page.locator('summary', { hasText: /Optional organizer tool: lock final time/i }).click();
      await organizer.page.locator('input[type="checkbox"]').first().check();
      await organizer.page.getByRole('button', { name: 'Finalize event' }).click();
      await expect(organizer.page.getByText('Final times locked')).toBeVisible();

      await organizer.page.reload();
      await expect(organizer.page.getByText(/Last event:\s*poll.completed/)).toBeVisible();
      await expect(organizer.page.getByText(/Deliveries:\s*2/)).toBeVisible();
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });
});

