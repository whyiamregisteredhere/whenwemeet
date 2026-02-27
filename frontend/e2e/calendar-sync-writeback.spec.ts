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

async function createOrganizerEventAndOpen(page: Page, title: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.locator('button[title^="Start slot"]').first().click();
  await page.getByRole('button', { name: 'Create event' }).click();
  await page.getByRole('link', { name: 'Open event' }).click();
  const slug = new URL(page.url()).pathname.split('/').filter(Boolean).at(-1);
  if (!slug) {
    throw new Error('Missing event slug');
  }
  return slug;
}

async function expandAdvancedOrganizerTools(page: Page): Promise<void> {
  const details = page
    .locator('details')
    .filter({ has: page.locator('summary', { hasText: /Advanced organizer tools/i }) })
    .first();
  if (!(await details.count())) {
    return;
  }
  const isOpen = await details.evaluate((node) => (node as HTMLDetailsElement).open);
  if (!isOpen) {
    await details.locator('summary').click();
  }
}

function providerCard(page: Page, providerLabel: 'Google Calendar' | 'Outlook Calendar') {
  return page.locator('div.rounded-xl.border.border-emerald-100.bg-white.p-3').filter({ has: page.getByText(providerLabel) }).first();
}

test.describe('Calendar sync and write-back flows', () => {
  test('saves conflict/write-back calendar configuration for connected provider @feature-12', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      const slug = await createOrganizerEventAndOpen(organizer.page, 'Calendar config save');
      api.seedCalendarConnection(slug, {
        provider: 'google',
        status: 'active',
        accountEmail: 'owner@example.com',
        calendars: [
          {
            id: 'primary',
            name: 'Primary',
            is_primary: true,
            selected_for_conflicts: true,
            selected_for_writeback: true
          },
          {
            id: 'team',
            name: 'Team',
            is_primary: false,
            selected_for_conflicts: true,
            selected_for_writeback: false
          }
        ]
      });

      await organizer.page.reload();
      await expandAdvancedOrganizerTools(organizer.page);

      const google = providerCard(organizer.page, 'Google Calendar');
      await expect(google.getByText(/Connected account/i)).toBeVisible();

      const primaryConflictCheckbox = google.getByRole('checkbox', { name: /^Primary/ });
      await primaryConflictCheckbox.uncheck();
      await google.getByLabel('Write-back calendar').selectOption('team');
      await google.getByRole('button', { name: 'Save calendar settings' }).click();

      await expect(google.getByText(/Conflict calendars selected/i)).toContainText('1');

      await organizer.page.reload();
      await expandAdvancedOrganizerTools(organizer.page);
      const googleAfterReload = providerCard(organizer.page, 'Google Calendar');
      await expect(googleAfterReload.getByRole('checkbox', { name: /^Primary/ })).not.toBeChecked();
      await expect(googleAfterReload.getByLabel('Write-back calendar')).toHaveValue('team');
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('shows reconnect-required state and blocks calendar config save @feature-12', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      const slug = await createOrganizerEventAndOpen(organizer.page, 'Calendar revoked state');
      api.seedCalendarConnection(slug, {
        provider: 'google',
        status: 'revoked',
        accountEmail: 'owner@example.com',
        calendars: [
          {
            id: 'primary',
            name: 'Primary',
            is_primary: true,
            selected_for_conflicts: true,
            selected_for_writeback: true
          }
        ]
      });

      await organizer.page.reload();
      await expandAdvancedOrganizerTools(organizer.page);

      const google = providerCard(organizer.page, 'Google Calendar');
      await expect(google.getByText('Reconnect required')).toBeVisible();
      await expect(google.getByText(/Connection is stale or revoked/i)).toBeVisible();
      await expect(google.getByRole('checkbox', { name: /^Primary/ })).toBeDisabled();
      await expect(google.getByRole('button', { name: 'Save calendar settings' })).toBeDisabled();
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('writes finalized event to calendar manually after lock @feature-12', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      const slug = await createOrganizerEventAndOpen(organizer.page, 'Manual calendar writeback');
      api.seedCalendarConnection(slug, {
        provider: 'google',
        status: 'active',
        accountEmail: 'owner@example.com',
        calendars: [
          {
            id: 'primary',
            name: 'Primary',
            is_primary: true,
            selected_for_conflicts: true,
            selected_for_writeback: true
          }
        ]
      });

      await organizer.page.reload();
      await expandAdvancedOrganizerTools(organizer.page);

      await organizer.page.getByLabel('Enable write-back').check();
      await organizer.page.getByRole('button', { name: 'Save write-back settings' }).click();

      const finalizeSection = organizer.page.locator('section').filter({ hasText: /Finalize mode/i }).first();
      await finalizeSection.getByRole('button', { name: 'Enter finalize mode' }).click();
      await finalizeSection.locator('div.max-h-52 input[type="checkbox"]').first().check();
      await finalizeSection.getByRole('button', { name: 'Finalize event' }).click();
      await expect(organizer.page.getByText('Final times locked')).toBeVisible();

      const writeNow = organizer.page.getByRole('button', { name: 'Write final decision' });
      await expect(writeNow).toBeEnabled();
      await writeNow.click();

      await expect(organizer.page.getByText(/Last write-back:\s*success via google/i)).toBeVisible();
      await expect(organizer.page.getByText(/Provider event ID:/i)).toBeVisible();
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });
});
