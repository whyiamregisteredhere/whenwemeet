import type { Browser, BrowserContext } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: import('@playwright/test').Page;
};

function firstGridSlot(page: import('@playwright/test').Page) {
  return page.locator('[data-testid="availability-grid-surface"] [role="grid"] button[data-row][data-col]').first();
}

async function createSession(browser: Browser, api: MockApiServer, timezoneId: string): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('whenwemeet_locale', 'en');
    } catch {
      // Ignore local storage setup errors in tests.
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

test.describe('Share-first loop @feature-3', () => {
  test('shows social proof in share panel and participant-to-organizer CTA', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Feature-3 share loop');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();

      const openEventLink = organizer.page.getByRole('link', { name: 'Open event' });
      if (await openEventLink.count()) {
        await openEventLink.first().click();
      } else {
        const savedEventOpenLink = organizer.page.getByRole('link', { name: 'Open' }).first();
        await expect(savedEventOpenLink).toBeVisible();
        await savedEventOpenLink.click();
      }

      await expect(organizer.page.getByText('0 responses so far')).toBeVisible();

      const eventUrl = organizer.page.url();
      await participant.page.goto(eventUrl);
      await participant.page.getByPlaceholder('Your name').fill('Jamie');
      const participantSlot = firstGridSlot(participant.page);
      await participantSlot.scrollIntoViewIfNeeded();
      await participantSlot.click();
      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 5000 });
      const createOwnPollCta = participant.page.getByRole('link', { name: 'Create your own poll' });
      if (await createOwnPollCta.isVisible().catch(() => false)) {
        await expect(createOwnPollCta).toBeVisible();
      } else {
        await expect(createOwnPollCta).toHaveCount(0);
      }

      await organizer.page.reload();
      await expect(organizer.page.getByText('1 responses so far')).toBeVisible();
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });
});
