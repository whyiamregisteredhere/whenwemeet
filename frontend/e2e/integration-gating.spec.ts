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

test.describe('Integration gating coverage', () => {
  test('shows provider setup guidance when Google/Outlook OAuth is not configured @feature-11', async ({ browser }) => {
    const api = new MockApiServer();
    api.setOverlayProviderStatus('google', {
      enabled: false,
      status: 'not_configured',
      setup_hint: 'Set required server environment variables before enabling OAuth.',
      missing_required_env: ['GO_CALENDAR_GOOGLE_CLIENT_ID', 'GO_CALENDAR_GOOGLE_CLIENT_SECRET']
    });
    api.setOverlayProviderStatus('outlook', {
      enabled: false,
      status: 'not_configured',
      setup_hint: 'Set required server environment variables before enabling OAuth.',
      missing_required_env: ['GO_CALENDAR_OUTLOOK_CLIENT_ID', 'GO_CALENDAR_OUTLOOK_CLIENT_SECRET']
    });

    const session = await createSession(browser, api, 'UTC');

    try {
      await session.page.goto('/');
      await session.page.getByRole('button', { name: 'Advanced' }).click();

      await expect(
        session.page.getByText('Google and Outlook OAuth are not configured on this server yet. You can still import an ICS file below.')
      ).toBeVisible();

      await expect(session.page.getByRole('button', { name: 'Google setup required' })).toBeDisabled();
      await expect(session.page.getByRole('button', { name: 'Outlook setup required' })).toBeDisabled();
      await expect(session.page.getByText(/GO_CALENDAR_GOOGLE_CLIENT_ID/)).toBeVisible();
      await expect(session.page.getByText(/GO_CALENDAR_OUTLOOK_CLIENT_ID/)).toBeVisible();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('shows invalid webhook URL error and keeps send-test disabled when config fails @feature-12', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Webhook invalid URL handling');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      const advancedTools = organizer.page
        .locator('details')
        .filter({ has: organizer.page.locator('summary', { hasText: /Advanced organizer tools/i }) })
        .first();
      await expect(advancedTools).toBeVisible();
      const isOpen = await advancedTools.evaluate((node) => (node as HTMLDetailsElement).open);
      if (!isOpen) {
        await advancedTools.locator('summary').click();
      }

      const webhookInput = advancedTools.getByLabel('Webhook URL');
      await expect(webhookInput).toBeVisible();
      await webhookInput.fill('not-a-valid-url');
      await advancedTools.getByRole('button', { name: 'Save webhook' }).click();

      await expect(organizer.page.getByText('invalid webhook url')).toBeVisible();
      await expect(advancedTools.getByRole('button', { name: 'Send test' })).toBeDisabled();
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });
});
