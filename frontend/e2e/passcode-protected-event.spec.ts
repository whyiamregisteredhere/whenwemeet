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
      const participantCreatePayloads: Array<Record<string, unknown>> = [];
      participant.page.on('request', (request) => {
        const url = new URL(request.url());
        if (request.method() === 'POST' && /\/api\/events\/[^/]+\/participants$/.test(url.pathname)) {
          try {
            participantCreatePayloads.push(JSON.parse(request.postData() || '{}'));
          } catch {
            participantCreatePayloads.push({});
          }
        }
      });

      await participant.page.getByPlaceholder('Your name').fill('Alex');
      const firstSlot = participant.page.locator('[data-testid="availability-grid-surface"] [role="grid"] button[data-row][data-col]').first();
      await firstSlot.scrollIntoViewIfNeeded();
      await firstSlot.click();
      await expect(participant.page.getByText('Required before the first vote.')).toBeVisible();
      await expect
        .poll(() => participantCreatePayloads.length, { timeout: 2000 })
        .toBe(0);

      await participant.page.getByPlaceholder('Enter voting passcode').fill('wrong');
      await firstSlot.click();
      const wrongPasscodeErrors = participant.page.getByText('Incorrect voting passcode.');
      await expect(wrongPasscodeErrors.first()).toBeVisible();
      await expect
        .poll(() => participantCreatePayloads.length, { timeout: 5000 })
        .toBe(1);
      expect(participantCreatePayloads[0]?.access_passcode).toBe('wrong');

      await participant.page.getByPlaceholder('Enter voting passcode').fill('team-secret');
      await firstSlot.click();
      await expect(participant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });
      await expect
        .poll(() => participantCreatePayloads.length, { timeout: 5000 })
        .toBe(2);
      expect(participantCreatePayloads[1]?.access_passcode).toBe('team-secret');
    } finally {
      await participant.context.close().catch(() => undefined);
    }
  });
});
