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
      // ignore local storage setup issues in tests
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

test.describe('Passcode-protected event voting', () => {
  test('requires passcode before first vote and accepts correct passcode', async ({ browser }) => {
    const api = new MockApiServer();
    const slug = api.seedOneTimeEvent({
      title: 'Protected poll',
      timezone: 'UTC',
      slotDurationMinutes: 30,
      slots: [{ date: '2026-01-14', time: '09:00' }],
      accessPasscode: 'team-secret'
    });
    const participant = await createSession(browser, api, 'UTC');

    try {
      await participant.page.goto(`/e/${slug}`);

      await participant.page.getByPlaceholder('Your name').fill('Alex');
      const firstSlot = participant.page.locator('[data-testid="availability-grid-surface"] button[aria-label]').first();
      await firstSlot.scrollIntoViewIfNeeded();
      await firstSlot.click();
      const requiredPasscodeErrors = participant.page.getByText('Enter the voting passcode before voting.');
      await expect(requiredPasscodeErrors.first()).toBeVisible();

      await participant.page.getByPlaceholder('Enter voting passcode').fill('wrong');
      await firstSlot.click();
      const wrongPasscodeErrors = participant.page.getByText('Incorrect voting passcode.');
      await expect(wrongPasscodeErrors.first()).toBeVisible();

      await participant.page.getByPlaceholder('Enter voting passcode').fill('team-secret');
      await firstSlot.click();
      await expect(participant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });
    } finally {
      await participant.context.close().catch(() => undefined);
    }
  });
});
