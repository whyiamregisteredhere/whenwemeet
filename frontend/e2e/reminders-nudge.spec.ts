import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

function toInputDateTime(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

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

test.describe('Reminder nudge flow @feature-9', () => {
  test('configures deadline and sends in-app reminder', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'UTC');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Feature-9 reminders');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();
      const eventUrl = organizer.page.url();

      await participant.page.goto(eventUrl);
      await participant.page.getByPlaceholder('Your name').fill('Jamie');
      const voteButton = participant.page.locator('button[title*="available"]').first();
      await voteButton.click();
      await expect(participant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });
      await voteButton.click();
      await expect(participant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });

      await organizer.page.reload();

      await expect(organizer.page.getByText('Reminders', { exact: true })).toBeVisible();
      await expect(organizer.page.getByText('Not set', { exact: true })).toBeVisible();

      const reminderInput = organizer.page.locator('input[type="datetime-local"]').first();
      await reminderInput.fill(toInputDateTime(new Date(Date.now() + 60 * 60 * 1000)));
      await organizer.page.getByRole('button', { name: 'Save deadline' }).click();
      await expect(organizer.page.getByText(/Overdue|Due soon|Scheduled/)).toBeVisible();

      await reminderInput.fill(toInputDateTime(new Date(Date.now() - 60 * 60 * 1000)));
      await organizer.page.getByRole('button', { name: 'Save deadline' }).click();
      await expect(organizer.page.getByText('Overdue')).toBeVisible();

      await reminderInput.fill(toInputDateTime(new Date(Date.now() + 60 * 60 * 1000)));
      await organizer.page.getByRole('button', { name: 'Save deadline' }).click();
      await organizer.page.getByRole('button', { name: 'Send nudge' }).click();
      await expect(organizer.page.getByText('Reminder sent')).toBeVisible();
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });
});
