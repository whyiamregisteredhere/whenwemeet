import { expect, test } from '@playwright/test';

import { createSession } from './support/testUtils';
import { MockApiServer } from './support/mockApi';

const CREATE_SHELL_BUDGET_MS = 1200;
const CREATE_SUCCESS_BUDGET_MS = 2500;
const EVENT_SHELL_BUDGET_MS = 1500;
const VOTE_SAVING_FEEDBACK_BUDGET_MS = 300;
const VOTE_SAVED_FEEDBACK_BUDGET_MS = 2200;

async function createEventAndOpen(page: import('@playwright/test').Page, title: string): Promise<string> {
  await page.getByLabel('Title').fill(title);
  await page.locator('button[title^="Start slot"]').first().click();
  await page.getByRole('button', { name: 'Create event' }).click();

  const openEventLink = page.getByRole('link', { name: 'Open event' });
  if (await openEventLink.count()) {
    await openEventLink.first().click();
    return page.url();
  }

  const savedEventOpenLink = page.getByRole('link', { name: 'Open' }).first();
  await expect(savedEventOpenLink).toBeVisible();
  await savedEventOpenLink.click();
  return page.url();
}

test.describe('Performance smoke', () => {
  test('create page shell is visible quickly and create success remains responsive @perf', async ({ browser }) => {
    const api = new MockApiServer();
    const { context, page } = await createSession(browser, api, 'UTC');

    try {
      const shellStart = Date.now();
      await page.goto('/');
      await expect(page.getByLabel('Title')).toBeVisible();
      const shellVisibleMs = Date.now() - shellStart;
      expect(shellVisibleMs).toBeLessThan(CREATE_SHELL_BUDGET_MS);

      const createStart = Date.now();
      await createEventAndOpen(page, 'Performance smoke event');
      await expect(page.getByTestId('availability-grid-surface')).toBeVisible();
      const createSuccessMs = Date.now() - createStart;
      expect(createSuccessMs).toBeLessThan(CREATE_SUCCESS_BUDGET_MS);
    } finally {
      await context.close().catch(() => undefined);
    }
  });

  test('event shell and vote confirmation stay within perceived-speed budgets @perf', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/New_York');

    try {
      await organizer.page.goto('/');
      const eventUrl = await createEventAndOpen(organizer.page, 'Vote performance smoke');
      const slug = new URL(eventUrl).pathname.split('/').filter(Boolean).at(-1);
      if (!slug) throw new Error('Missing event slug');

      const shellStart = Date.now();
      await participant.page.goto(`/e/${slug}`);
      await expect(participant.page.getByPlaceholder('Your name')).toBeVisible();
      const eventShellMs = Date.now() - shellStart;
      expect(eventShellMs).toBeLessThan(EVENT_SHELL_BUDGET_MS);

      await participant.page.getByPlaceholder('Your name').fill('Speed voter');
      await expect(participant.page.getByTestId('availability-grid-surface')).toBeVisible();

      const voteTarget = participant.page.locator('button[title*="participants"]').first();
      await expect(voteTarget).toBeVisible();

      const voteStart = Date.now();
      await voteTarget.click();
      await expect(
        participant.page.locator('[data-testid="vote-save-status"]:is([data-state="saving"],[data-state="local"])')
      ).toBeVisible();
      const voteSavingFeedbackMs = Date.now() - voteStart;
      expect(voteSavingFeedbackMs).toBeLessThan(VOTE_SAVING_FEEDBACK_BUDGET_MS);

      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible();
      const voteSavedFeedbackMs = Date.now() - voteStart;
      expect(voteSavedFeedbackMs).toBeLessThan(VOTE_SAVED_FEEDBACK_BUDGET_MS);
    } finally {
      await organizer.context.close().catch(() => undefined);
      await participant.context.close().catch(() => undefined);
    }
  });
});
