import { expect, test, type Page } from '@playwright/test';

import { MockApiServer } from './support/mockApi';
import { createSession } from './support/testUtils';

const BROKEN_TEXT_PATTERNS = [
  /Something went wrong/i,
  /Worker threw exception/i,
  /undefined is not an object/i,
  /Failed to fetch/i,
  /NaN:NaN/
];

async function expectNoBrokenSurface(page: Page, label: string): Promise<void> {
  const text = await page.evaluate(() => document.body?.innerText || '');
  for (const pattern of BROKEN_TEXT_PATTERNS) {
    expect(text, `${label}: matched broken text ${pattern}`).not.toMatch(pattern);
  }
}

async function createSpecificTimeEvent(page: Page, title: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  const pickSpecificTimesButton = page.getByRole('button', { name: 'Pick specific times instead' });
  if (await pickSpecificTimesButton.count()) {
    await pickSpecificTimesButton.click();
  }
  const firstSlot = page.locator('button[title^="Start slot"]').first();
  await expect(firstSlot).toBeVisible();
  await firstSlot.click();
  const createResponsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
  );
  await page.getByRole('button', { name: 'Create event' }).click();
  const response = await createResponsePromise;
  expect(response.status()).toBe(201);
  const payload = (await response.json()) as { slug: string };
  return page.evaluate((slug) => `${window.location.origin}/e/${slug}`, payload.slug);
}

async function participantSlotByIndex(page: Page, index = 0) {
  const buttons = page
    .getByTestId('availability-grid-surface')
    // Desktop cells carry an aria-label; mobile list rows carry data-slot-start-utc.
    .locator('button[aria-label], button[data-slot-start-utc]');
  await buttons.first().waitFor();
  const count = await buttons.count();
  let matched = -1;
  for (let i = 0; i < count; i += 1) {
    const button = buttons.nth(i);
    const label = (await button.getAttribute('aria-label')) || (await button.getAttribute('data-slot-start-utc')) || '';
    if (!/\d{1,2}:\d{2}/.test(label)) {
      continue;
    }
    matched += 1;
    if (matched === index) {
      return button;
    }
  }
  throw new Error(`No participant slot found for index ${index}`);
}

test.describe('Confused user recovery', () => {
  test('desktop participant repeated wrong-order taps show one stable error and recover cleanly', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'UTC');
    let joinRequests = 0;

    participant.page.on('request', (request) => {
      if (
        request.method() === 'POST' &&
        /\/api\/events\/[^/]+\/participants$/.test(new URL(request.url()).pathname)
      ) {
        joinRequests += 1;
      }
    });

    try {
      const eventUrl = await createSpecificTimeEvent(organizer.page, 'Confused desktop recovery');
      await participant.page.goto(eventUrl);
      await expect(participant.page.getByTestId('availability-grid-surface')).toBeVisible();

      const firstSlot = await participantSlotByIndex(participant.page, 0);
      await expect(firstSlot).toHaveAttribute('aria-disabled', 'true');
      const gridSurface = participant.page.getByTestId('availability-grid-surface');
      await gridSurface.click({ position: { x: 140, y: 220 } });
      await gridSurface.click({ position: { x: 140, y: 220 } });
      await gridSurface.click({ position: { x: 140, y: 220 } });

      await expect(participant.page.getByText('Name is required before selecting a time.')).toBeVisible();
      await expect(participant.page.getByPlaceholder('Your name')).toBeFocused();
      expect(joinRequests).toBe(0);
      await expectNoBrokenSurface(participant.page, 'desktop-name-required');

      await participant.page.getByPlaceholder('Your name').fill('Desktop recovery');
      await firstSlot.click();
      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="local"]')).toBeVisible();
      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 5000 });
      expect(joinRequests).toBe(1);
      await expectNoBrokenSurface(participant.page, 'desktop-recovered');
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('mobile participant repeated wrong-order taps recover cleanly after entering a name', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participantContext = await browser.newContext({
      locale: 'en-US',
      timezoneId: 'America/Toronto',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });
    await participantContext.addInitScript(() => {
      window.localStorage.setItem('whenwemeet_locale', 'en');
      Object.defineProperty(window, 'EventSource', { configurable: true, value: undefined });
    });
    await api.install(participantContext);
    const participant = await participantContext.newPage();

    try {
      const eventUrl = await createSpecificTimeEvent(organizer.page, 'Confused mobile recovery');
      await participant.goto(eventUrl);
      await expect(participant.getByTestId('availability-grid-surface')).toBeVisible();

      // Pick by position: the Toronto label shifts by an hour across DST.
      const firstSlot = await participantSlotByIndex(participant, 0);
      await expect(firstSlot).toBeVisible();
      await expect(firstSlot).toHaveAttribute('aria-disabled', 'true');
      const gridSurface = participant.getByTestId('availability-grid-surface');
      await gridSurface.click({ position: { x: 180, y: 260 } });
      await gridSurface.click({ position: { x: 180, y: 260 } });
      await expect(participant.getByText('Name is required before selecting a time.')).toBeVisible();
      await expect(participant.getByPlaceholder('Your name')).toBeFocused();
      await expectNoBrokenSurface(participant, 'mobile-wrong-order');

      await participant.getByPlaceholder('Your name').fill('Mobile recovery');
      await firstSlot.click();
      await expect(participant.locator('[data-testid="vote-save-status"][data-state="local"]')).toBeVisible();
      await expect(participant.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 5000 });
      await expectNoBrokenSurface(participant, 'mobile-recovered');
    } finally {
      await participantContext.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('desktop participant can click while join is still pending without breaking the page', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'UTC');
    let joinRequests = 0;

    await participant.page.route('**/api/events/*/participants', async (route) => {
      if (route.request().method() === 'POST') {
        joinRequests += 1;
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
      await route.fallback();
    });

    try {
      const eventUrl = await createSpecificTimeEvent(organizer.page, 'Pending join chaos');
      await participant.page.goto(eventUrl);
      await participant.page.getByPlaceholder('Your name').fill('Pending join');

      const firstSlot = await participantSlotByIndex(participant.page, 0);
      await firstSlot.click();
      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="local"]')).toBeVisible();
      await expect(participant.page.getByText('Joining event...').first()).toBeVisible({ timeout: 5000 });

      const secondSlot = await participantSlotByIndex(participant.page, 0);
      await secondSlot.click();
      await participant.page.getByRole('button', { name: 'If needed', exact: true }).click();

      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 6000 });
      expect(joinRequests).toBe(1);
      await expectNoBrokenSurface(participant.page, 'pending-join-chaos');
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('create flow recovers after wrong-order recurring toggles and validation on mobile', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await browser.newContext({
      locale: 'en-US',
      timezoneId: 'UTC',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });
    await session.addInitScript(() => {
      window.localStorage.setItem('whenwemeet_locale', 'en');
      Object.defineProperty(window, 'EventSource', { configurable: true, value: undefined });
    });
    await api.install(session);
    const page = await session.newPage();

    try {
      await page.goto('/');
      await page.getByRole('button', { name: 'Recurring' }).click();
      for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']) {
        await page.getByRole('button', { name: day }).click();
      }
      await page.getByRole('button', { name: 'Create event' }).click();
      await expect(page.getByText('Select at least one weekday for recurring events.')).toBeVisible();

      await page.getByLabel('Title').fill('Recovered create flow');
      await page.getByRole('button', { name: 'Mon' }).click();
      await page.getByRole('button', { name: 'Create event' }).click();

      await expect(page.getByRole('heading', { name: 'Event ready' })).toBeVisible({ timeout: 5000 });
      await expectNoBrokenSurface(page, 'create-recovery-mobile');
    } finally {
      await session.close().catch(() => undefined);
    }
  });
});
