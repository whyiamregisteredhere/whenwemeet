import type { Browser, BrowserContext, BrowserContextOptions, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

async function createSession(
  browser: Browser,
  api: MockApiServer,
  options: BrowserContextOptions = {}
): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId: 'UTC',
    ...options
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('whenwemeet_locale', 'en');
    } catch {
      // Ignore localStorage write failures in test setup.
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

async function createDefaultEvent(page: Page, title: string): Promise<{ slug: string; eventUrl: string }> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.locator('button[title^="Start slot"]').first().click();
  const createResponsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
  );
  await page.getByRole('button', { name: 'Create event' }).click();
  const response = await createResponsePromise;
  expect(response.status()).toBe(201);
  const payload = (await response.json()) as { slug: string };
  return {
    slug: payload.slug,
    eventUrl: await page.evaluate((eventSlug) => `${window.location.origin}/e/${eventSlug}`, payload.slug)
  };
}

async function createTwoSlotEvent(page: Page, title: string): Promise<{ slug: string; eventUrl: string }> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  const firstSlot = await voteButtonByIndex(page, 0);
  await firstSlot.click();
  const secondSlot = await voteButtonByIndex(page, 1);
  await secondSlot.click();
  const createResponsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
  );
  await page.getByRole('button', { name: 'Create event' }).click();
  const response = await createResponsePromise;
  expect(response.status()).toBe(201);
  const payload = (await response.json()) as { slug: string };
  return {
    slug: payload.slug,
    eventUrl: await page.evaluate((eventSlug) => `${window.location.origin}/e/${eventSlug}`, payload.slug)
  };
}

async function createThreeSlotEvent(page: Page, title: string): Promise<{ slug: string; eventUrl: string }> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  const pickSpecificTimesButton = page.getByRole('button', { name: 'Pick specific times instead' });
  if (await pickSpecificTimesButton.count()) {
    await pickSpecificTimesButton.click();
  }
  await expect(page.locator('button[title^="Start slot"]').first()).toBeVisible();
  const firstSlot = await voteButtonByIndex(page, 0);
  await firstSlot.click();
  const secondSlot = await voteButtonByIndex(page, 1);
  await secondSlot.click();
  const thirdSlot = await voteButtonByIndex(page, 2);
  await thirdSlot.click();
  const createResponsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
  );
  await page.getByRole('button', { name: 'Create event' }).click();
  const response = await createResponsePromise;
  expect(response.status()).toBe(201);
  const payload = (await response.json()) as { slug: string };
  return {
    slug: payload.slug,
    eventUrl: await page.evaluate((eventSlug) => `${window.location.origin}/e/${eventSlug}`, payload.slug)
  };
}

async function voteButtonByIndex(page: Page, index = 0) {
  const createButtons = page.locator('button[title^="Start slot"]');
  const createButtonCount = await createButtons.count();
  if (createButtonCount > 0) {
    let matched = -1;
    for (let i = 0; i < createButtonCount; i += 1) {
      if (!(await createButtons.nth(i).isVisible())) {
        continue;
      }
      matched += 1;
      if (matched === index) {
        return createButtons.nth(i);
      }
    }
    throw new Error(`No create-page slot button found for index ${index}`);
  }

  const participantGridColumn = page.getByTestId('participant-grid-column');
  const scopedGrid = (await participantGridColumn.count())
    ? participantGridColumn.locator('[data-testid="availability-grid-surface"]')
    : page.getByTestId('availability-grid-surface');
  // Desktop cells carry an aria-label; mobile list rows carry data-slot-start-utc.
  const buttons = scopedGrid.locator('button[aria-label], button[data-slot-start-utc]');
  await buttons.first().waitFor();
  const count = await buttons.count();
  let matched = -1;
  for (let i = 0; i < count; i += 1) {
    if (!(await buttons.nth(i).isVisible())) {
      continue;
    }
    const label = (
      (await buttons.nth(i).getAttribute('aria-label')) ||
      (await buttons.nth(i).getAttribute('title')) ||
      (await buttons.nth(i).getAttribute('data-slot-start-utc')) ||
      ''
    ).trim();
    if (!/\d{1,2}:\d{2}/.test(label)) {
      continue;
    }
    matched += 1;
    if (matched === index) {
      return buttons.nth(i);
    }
  }
  throw new Error(`No vote button found for index ${index}`);
}

test.describe('Real behavior smoke', () => {
  test('participant can recover from interrupted vote save by retrying another selection', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api);
    const participant = await createSession(browser, api, { timezoneId: 'America/Toronto' });
    let failNextSave = true;

    await participant.context.route('**/api/events/*/participants/*/availability', async (route) => {
      if (route.request().method() === 'PUT' && failNextSave) {
        failNextSave = false;
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Save temporarily failed' })
        });
        return;
      }
      await route.fallback();
    });

    try {
      const created = await createTwoSlotEvent(organizer.page, 'Interrupted vote save');
      await participant.page.goto(created.eventUrl);
      await participant.page.getByPlaceholder('Your name').fill('Retry voter');

      const firstSlot = await voteButtonByIndex(participant.page, 0);
      const failedSaveResponse = participant.page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          new URL(response.url()).pathname.includes('/participants/') &&
          new URL(response.url()).pathname.endsWith('/availability') &&
          response.status() === 503
      );
      await firstSlot.click();
      await failedSaveResponse;
      // A failed save stays visible next to the grid with a Retry action.
      const saveStatus = participant.page.getByTestId('vote-save-status');
      await expect(saveStatus).toHaveAttribute('data-state', 'failed');
      await expect(saveStatus.getByRole('button', { name: 'Retry' })).toBeVisible();

      const secondSlot = await voteButtonByIndex(participant.page, 1);
      await secondSlot.click();
      await expect(saveStatus).toHaveAttribute('data-state', 'saved', { timeout: 5000 });
      await expect(saveStatus.getByRole('button', { name: 'Retry' })).toHaveCount(0);
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('reload during in-flight create does not leave the page in a broken ghost state', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api);
    let firstCreateIntercepted = true;

    await session.page.route('**/api/events', async (route) => {
      if (route.request().method() === 'POST' && firstCreateIntercepted) {
        firstCreateIntercepted = false;
        await new Promise((resolve) => setTimeout(resolve, 2000));
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            slug: 'ghost-create',
            organizer_token: 'ghost-organizer-token',
            share_url: `${new URL(route.request().url()).origin}/s/ghost-create`
          })
        });
        return;
      }
      await route.fallback();
    });

    try {
      await session.page.goto('/');
      await session.page.getByLabel('Title').fill('In-flight create reload');
      await session.page.locator('button[title^="Start slot"]').first().click();
      await session.page.getByRole('button', { name: 'Create event' }).click();
      await session.page.reload();

      await expect(session.page.locator('h1').filter({ hasText: 'Create event' })).toBeVisible();
      await expect(session.page.getByRole('heading', { name: 'Event ready' })).toHaveCount(0);

      const recovered = await createDefaultEvent(session.page, 'Recovered after in-flight reload');
      await session.page.goto(recovered.eventUrl);
      await expect(session.page.getByRole('heading', { name: 'Recovered after in-flight reload' })).toBeVisible();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('participant can reopen from shared link after browser restart with recovered identity and vote', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api);
    const participant = await createSession(browser, api, { timezoneId: 'America/Toronto' });

    try {
      const created = await createDefaultEvent(organizer.page, 'Restart recovery');

      await participant.page.goto(created.eventUrl);
      await participant.page.getByPlaceholder('Your name').fill('Restart voter');
      const selectedSlot = await voteButtonByIndex(participant.page, 0);
      const saveResponsePromise = participant.page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          /\/api\/events\/[^/]+\/participants\/[^/]+\/availability$/.test(new URL(response.url()).pathname) &&
          response.status() === 200
      );
      await selectedSlot.click();
      await saveResponsePromise;
      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 5000 });
      await expect
        .poll(
          async () =>
            participant.page.evaluate((eventSlug) => {
              const raw = window.localStorage.getItem(`whenwemeet:participant:${eventSlug}`);
              if (!raw) {
                return 0;
              }
              const parsed = JSON.parse(raw) as { participantId?: string; editToken?: string };
              if (!parsed.participantId) {
                return 0;
              }
              return fetch(`/api/events/${eventSlug}`, {
                headers: {
                  'X-Participant-Id': parsed.participantId,
                  ...(parsed.editToken ? { 'X-Edit-Token': parsed.editToken } : {})
                }
              })
                .then((response) => response.json())
                .then((payload: { my_availability?: string[] }) => payload.my_availability?.length ?? 0)
                .catch(() => 0);
            }, created.slug),
          { timeout: 10_000 }
        )
        .toBe(1);

      const storageState = await participant.context.storageState();
      await participant.context.close().catch(() => undefined);

      const restarted = await createSession(browser, api, {
        timezoneId: 'America/Toronto',
        storageState
      });
      try {
        await restarted.page.goto(created.eventUrl);
        await expect(restarted.page.getByRole('heading', { name: 'Restart recovery' })).toBeVisible();
        await expect(restarted.page.getByPlaceholder('Your name')).toHaveCount(0);
        await expect
          .poll(
            async () => {
              const pressedCount = await restarted.page
                .locator('[data-testid="availability-grid-surface"] button[aria-pressed="true"]')
                .count();
              const recoveredCount = await restarted.page.evaluate((eventSlug) => {
                const raw = window.localStorage.getItem(`whenwemeet:participant:${eventSlug}`);
                if (!raw) {
                  return 0;
                }
                const parsed = JSON.parse(raw) as { participantId?: string; editToken?: string };
                if (!parsed.participantId) {
                  return 0;
                }
                return fetch(`/api/events/${eventSlug}`, {
                  headers: {
                    'X-Participant-Id': parsed.participantId,
                    ...(parsed.editToken ? { 'X-Edit-Token': parsed.editToken } : {})
                  }
                })
                  .then((response) => response.json())
                  .then((payload: { my_availability?: string[] }) => payload.my_availability?.length ?? 0)
                  .catch(() => 0);
              }, created.slug);
              return { pressedCount, recoveredCount };
            },
            { timeout: 10_000 }
          )
          .toEqual({ pressedCount: 1, recoveredCount: 1 });
      } finally {
        await restarted.context.close().catch(() => undefined);
      }
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('desktop rapid multi-slot clicking batches into one save after the final pause', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api);
    const participant = await createSession(browser, api, { timezoneId: 'America/Toronto' });
    let availabilityWrites = 0;

    participant.page.on('request', (request) => {
      if (
        request.method() === 'PUT' &&
        /\/api\/events\/[^/]+\/participants\/[^/]+\/availability$/.test(new URL(request.url()).pathname)
      ) {
        availabilityWrites += 1;
      }
    });

    try {
      const created = await createThreeSlotEvent(organizer.page, 'Desktop rapid vote batching');
      await participant.page.goto(created.eventUrl);
      await participant.page.getByPlaceholder('Your name').fill('Desktop batch voter');

      const firstSlot = await voteButtonByIndex(participant.page, 0);
      await firstSlot.click();
      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 5000 });
      expect(availabilityWrites).toBe(1);

      const secondSlot = await voteButtonByIndex(participant.page, 1);
      const thirdSlot = await voteButtonByIndex(participant.page, 2);
      await secondSlot.click();
      await thirdSlot.click();
      await firstSlot.click();

      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saving"]')).toBeVisible();
      await participant.page.waitForTimeout(800);
      expect(availabilityWrites).toBe(1);

      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 2500 });
      await expect.poll(() => availabilityWrites).toBe(2);
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('mobile rapid multi-slot clicking batches into one save after the final pause', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api);
    const participant = await createSession(browser, api, {
      timezoneId: 'America/Toronto',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });
    let availabilityWrites = 0;

    participant.page.on('request', (request) => {
      if (
        request.method() === 'PUT' &&
        /\/api\/events\/[^/]+\/participants\/[^/]+\/availability$/.test(new URL(request.url()).pathname)
      ) {
        availabilityWrites += 1;
      }
    });

    try {
      const created = await createThreeSlotEvent(organizer.page, 'Mobile rapid vote batching');
      await participant.page.goto(created.eventUrl);
      await expect(participant.page.getByTestId('availability-grid-surface')).toBeVisible();
      await participant.page.getByPlaceholder('Your name').fill('Mobile batch voter');

      // Pick slots by position: their Toronto labels shift by an hour across DST.
      const firstSlot = await voteButtonByIndex(participant.page, 0);
      await expect(firstSlot).toBeVisible();
      await firstSlot.click();
      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 5000 });
      expect(availabilityWrites).toBe(1);

      const secondSlot = await voteButtonByIndex(participant.page, 1);
      const thirdSlot = await voteButtonByIndex(participant.page, 2);
      await secondSlot.click();
      await thirdSlot.click();
      await firstSlot.click();

      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saving"]')).toBeVisible();
      await participant.page.waitForTimeout(800);
      expect(availabilityWrites).toBe(1);

      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 2500 });
      await expect.poll(() => availabilityWrites).toBe(2);
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });
});
