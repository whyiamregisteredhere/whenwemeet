import type { Browser, BrowserContext, BrowserContextOptions, Locator, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

async function createMobileSession(
  browser: Browser,
  api: MockApiServer,
  options: Partial<BrowserContextOptions> = {}
): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId: 'UTC',
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    ...options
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

async function createDesktopSession(browser: Browser, api: MockApiServer): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId: 'UTC'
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

async function expectInsideViewport(page: Page, locator: Locator): Promise<void> {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) {
    throw new Error('Missing bounding box or viewport size');
  }
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
}

async function createEventFromDesktop(page: Page, title: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Title (optional)').fill(title);
  await page.locator('button[title^="Start slot"]').first().click();
  const createResponsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
  );
  await page.getByRole('button', { name: 'Create event' }).click();
  const response = await createResponsePromise;
  expect(response.status()).toBe(201);
  const payload = (await response.json()) as { slug: string };
  return await page.evaluate((slug) => `${window.location.origin}/e/${slug}`, payload.slug);
}

async function joinParticipantViaApi(page: Page, eventUrl: string, name: string, timezone: string): Promise<void> {
  const slug = new URL(eventUrl).pathname.split('/').filter(Boolean).at(-1);
  if (!slug) {
    throw new Error('Missing event slug');
  }
  await page.evaluate(async ({ eventSlug, participantName, participantTimezone }) => {
    const response = await fetch(`/api/events/${eventSlug}/participants`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: participantName,
        timezone: participantTimezone
      })
    });
    if (!response.ok) {
      throw new Error(`Failed to create participant: ${response.status}`);
    }
    const payload = await response.json() as { participant: { id: string }; edit_token: string };
    window.localStorage.setItem(
      `commontime:participant:${eventSlug}`,
      JSON.stringify({
        participantId: payload.participant.id,
        editToken: payload.edit_token
      })
    );
  }, {
    eventSlug: slug,
    participantName: name,
    participantTimezone: timezone
  });
}

test.describe('Mobile recovery smoke', () => {
  test('mobile validation error stays visible and recoverable during create', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createMobileSession(browser, api);

    try {
      await session.page.goto('/');
      await session.page.getByRole('button', { name: 'One-time' }).click();

      const selectedDate = session.page.locator('[role="grid"][aria-label="Date picker"] button[aria-pressed="true"]').first();
      await expect(selectedDate).toBeVisible();
      const recoveryDate = session.page.locator('[role="grid"][aria-label="Date picker"] button:not([aria-disabled="true"])').first();
      await recoveryDate.scrollIntoViewIfNeeded();
      await recoveryDate.click();

      const createButton = session.page.getByRole('button', { name: 'Create event' });
      await createButton.click();

      const errorBanner = session.page.getByText('Add at least one date for one-time events.');
      await expectInsideViewport(session.page, errorBanner);
      await expectInsideViewport(session.page, createButton);

      await recoveryDate.click();
      await session.page.getByRole('button', { name: 'Pick specific times instead' }).click();
      await session.page.locator('button[title^="Start slot"]').first().click();
      const createResponsePromise = session.page.waitForResponse(
        (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
      );
      await createButton.click();
      const response = await createResponsePromise;
      expect(response.status()).toBe(201);
      await expect(session.page.getByRole('heading', { name: 'Event ready' })).toBeVisible();
      await expect(errorBanner).toHaveCount(0);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('mobile backend create error stays visible and user can retry successfully', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createMobileSession(browser, api);
    let failNextCreate = true;

    await session.page.route('**/api/events', async (route) => {
      if (route.request().method() === 'POST' && failNextCreate) {
        failNextCreate = false;
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Server unavailable' })
        });
        return;
      }
      await route.fallback();
    });

    try {
      await session.page.goto('/');
      await session.page.getByLabel('Title (optional)').fill('Mobile retry after server error');
      await session.page.getByRole('button', { name: 'Pick specific times instead' }).click();
      await session.page.locator('button[title^="Start slot"]').first().click();

      const createButton = session.page.getByRole('button', { name: 'Create event' });
      await createButton.click();

      const errorBanner = session.page.getByText('Server unavailable');
      await expectInsideViewport(session.page, errorBanner);
      await expectInsideViewport(session.page, createButton);

      const createResponsePromise = session.page.waitForResponse(
        (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events' && response.status() === 201
      );
      await createButton.click();
      await createResponsePromise;
      await expect(session.page.getByRole('heading', { name: 'Event ready' })).toBeVisible();
      await expect(errorBanner).toHaveCount(0);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('mobile participant vote stays selected after reload', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createDesktopSession(browser, api);
    const participant = await createMobileSession(browser, api, { timezoneId: 'America/Toronto' });

    try {
      const eventUrl = await createEventFromDesktop(organizer.page, 'Mobile vote persistence');

      await participant.page.goto(eventUrl);
      await joinParticipantViaApi(participant.page, eventUrl, 'Mobile voter', 'America/Toronto');
      await participant.page.reload();
      await expect(participant.page.getByRole('heading', { name: 'Mobile vote persistence' })).toBeVisible();
      await expect(participant.page.getByPlaceholder('Your name')).toHaveCount(0);

      const slotButton = participant.page
        .locator('[data-testid="availability-grid-surface"] button')
        .filter({ hasText: /\d{2}:\d{2}-\d{2}:\d{2}/ })
        .first();
      await slotButton.scrollIntoViewIfNeeded();
      const slotText = await slotButton.innerText();
      const slotRange = slotText.match(/\d{2}:\d{2}-\d{2}:\d{2}/)?.[0];
      expect(slotRange).toBeTruthy();
      const saveResponsePromise = participant.page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          /\/api\/events\/[^/]+\/participants\/[^/]+\/availability$/.test(new URL(response.url()).pathname) &&
          response.status() === 200
      );
      await slotButton.tap();
      await expect(slotButton).toHaveAttribute('aria-pressed', 'true');
      await saveResponsePromise;

      await participant.page.reload();
      await expect(participant.page.getByRole('heading', { name: 'Mobile vote persistence' })).toBeVisible();

      const reloadedSlotButton = participant.page
        .locator('[data-testid="availability-grid-surface"] button')
        .filter({ hasText: slotRange ?? '' })
        .first();
      await expect(reloadedSlotButton).toBeVisible();
      await expect(reloadedSlotButton).toHaveAttribute('aria-pressed', 'true');
      await expect(participant.page.getByRole('heading', { name: 'Mobile vote persistence' })).toBeVisible();
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });
});
