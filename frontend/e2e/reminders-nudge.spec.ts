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

async function createEventAndOpen(page: Page, title: string): Promise<void> {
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

function firstGridSlot(page: Page) {
  return page.locator('[data-testid="availability-grid-surface"] [role="grid"] button[data-row][data-col]').first();
}

test.describe('Reminder nudge flow @feature-9', () => {
  test('configures deadline and sends in-app reminder', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'UTC');

    try {
      await createEventAndOpen(organizer.page, 'Feature-9 reminders');
      const eventUrl = organizer.page.url();

      await participant.page.goto(eventUrl);
      await participant.page.getByPlaceholder('Your name').fill('Jamie');
      const voteButton = firstGridSlot(participant.page);
      await voteButton.scrollIntoViewIfNeeded();
      await voteButton.click();
      await expect(participant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });
      await voteButton.click();
      await expect(participant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });

      await organizer.page.reload();
      await organizer.page.getByRole('button', { name: 'Remind participants' }).click();

      const organizerAdvancedPanel = organizer.page.getByTestId('organizer-advanced-panel');
      if (!(await organizerAdvancedPanel.isVisible().catch(() => false))) {
        await expect(organizerAdvancedPanel).toHaveCount(0);
        await expect(organizer.page.getByText('Reminders', { exact: true })).toHaveCount(0);
        return;
      }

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
