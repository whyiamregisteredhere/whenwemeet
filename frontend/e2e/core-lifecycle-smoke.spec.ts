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
      // Ignore local storage write failures in test setup.
    }
    Object.defineProperty(window, 'EventSource', {
      configurable: true,
      value: undefined
    });
  });
  await api.install(context);
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    console.error(`[pageerror:${timezoneId}] ${error.stack || error.message}`);
  });
  page.on('console', (message) => {
    if (message.type() === 'error') {
      console.error(`[console:${timezoneId}] ${message.text()}`);
    }
  });
  return { context, page };
}

async function startCreateFlow(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('h1').filter({ hasText: 'Create event' })).toBeVisible();
  await expect(page.getByLabel('Title (optional)')).toBeVisible();
}

async function createDefaultEvent(page: Page, title: string): Promise<{ slug: string; eventUrl: string }> {
  await startCreateFlow(page);
  await page.getByLabel('Title (optional)').fill(title);
  await page.locator('button[title^="Start slot"]').first().click();
  const createResponsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
  );
  await page.getByRole('button', { name: 'Create event' }).click();
  const response = await createResponsePromise;
  expect(response.status()).toBe(201);
  const payload = (await response.json()) as { slug: string };
  const slug = payload.slug;

  await expect
    .poll(
      async () =>
        page.evaluate((storageKey) => window.localStorage.getItem(storageKey), `commontime:org:${slug}`),
      { timeout: 5000 }
    )
    .not.toBeNull();

  return {
    slug,
    eventUrl: await page.evaluate((eventSlug) => `${window.location.origin}/e/${eventSlug}`, slug)
  };
}

async function joinParticipant(page: Page, name: string): Promise<void> {
  await expect(page.getByPlaceholder('Your name')).toBeVisible();
  await page.getByPlaceholder('Your name').fill(name);
}

async function voteFirstAvailableSlot(page: Page): Promise<void> {
  const slot = page.locator('button[title*="participants"]').first();
  await expect(slot).toBeVisible();
  await slot.click();
  await expect(page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });
}

async function finalizeFirstSlot(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Close voting' }).click();
  const checkbox = page.locator('input[type="checkbox"]').first();
  await expect(checkbox).toBeVisible();
  await checkbox.check();
  await page.getByRole('button', { name: 'Finalize event' }).click();
  await expect(page.getByTestId('final-answer-card')).toBeVisible();
}

test.describe('Core lifecycle smoke', () => {
  test('create flow stays operable after mid-draft reload', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      await startCreateFlow(organizer.page);
      await organizer.page.getByLabel('Title (optional)').fill('Interrupted draft');
      await organizer.page.locator('button[title^="Start slot"]').first().click();

      await organizer.page.reload();
      await expect(organizer.page.locator('h1').filter({ hasText: 'Create event' })).toBeVisible();
      const created = await createDefaultEvent(organizer.page, 'Recovered after reload');
      await organizer.page.goto(created.eventUrl);
      await expect(organizer.page.getByRole('heading', { name: 'Recovered after reload' })).toBeVisible();
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('event stays valid across create, multi-user voting, reload, and finalization', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participantA = await createSession(browser, api, 'America/Toronto');
    const participantB = await createSession(browser, api, 'Europe/Berlin');
    const sessionsToClose = [participantB.context, participantA.context, organizer.context];

    try {
      const created = await createDefaultEvent(organizer.page, 'Lifecycle smoke');
      const eventUrl = created.eventUrl;
      await organizer.page.goto(eventUrl);

      await organizer.page.reload();
      await expect(organizer.page.getByRole('heading', { name: 'Lifecycle smoke' })).toBeVisible();

      await participantA.page.goto(eventUrl);
      await joinParticipant(participantA.page, 'Alex');
      await voteFirstAvailableSlot(participantA.page);
      await participantA.page.reload();
      await expect(participantA.page.getByRole('heading', { name: 'Lifecycle smoke' })).toBeVisible();
      await expect(participantA.page.locator('button[title*="participants"]').first()).toBeVisible();

      await participantB.page.goto(eventUrl);
      await joinParticipant(participantB.page, 'Blair');
      await voteFirstAvailableSlot(participantB.page);
      await participantB.page.reload();
      await expect(participantB.page.getByRole('heading', { name: 'Lifecycle smoke' })).toBeVisible();
      await expect(participantB.page.locator('button[title*="participants"]').first()).toBeVisible();

      await finalizeFirstSlot(organizer.page);
      await organizer.page.reload();
      await expect(organizer.page.getByTestId('final-answer-card')).toBeVisible();
    } finally {
      for (const context of sessionsToClose) {
        await context.close().catch(() => undefined);
      }
    }
  });
});
