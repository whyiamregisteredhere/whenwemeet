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
  options: BrowserContextOptions
): Promise<Session> {
  const context = await browser.newContext(options);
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

async function createDenseAnyTimeEvent(page: Page, title: string): Promise<string> {
  await page.goto('/');
  return page.evaluate(async ({ eventTitle }) => {
    const response = await fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: eventTitle,
        event_type: 'one_time',
        event_timezone: 'America/Toronto',
        slot_duration_minutes: 30,
        allow_if_needed: true,
        any_time: true,
        one_time_dates: ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09'],
        daily_start_time: '08:00',
        daily_end_time: '20:00',
        proposed_slots: []
      })
    });
    if (!response.ok) {
      throw new Error(`Failed to create dense any-time event: ${response.status}`);
    }
    const payload = (await response.json()) as { slug: string };
    return `${window.location.origin}/e/${payload.slug}`;
  }, { eventTitle: title });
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

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 2);
}

async function expectVotePersistsAfterReload(
  page: Page,
  options: {
    nextDayClicks?: number;
    slotIndex: number;
  }
): Promise<void> {
  await page.reload();
  for (let index = 0; index < (options.nextDayClicks ?? 0); index += 1) {
    await page.getByRole('button', { name: 'Next day' }).click();
  }
  const reloadedSlot = page
    .locator('[data-testid="availability-grid-surface"] button')
    .filter({ hasText: /\d{2}:\d{2}-\d{2}:\d{2}/ })
    .nth(options.slotIndex);
  await expect(reloadedSlot).toBeVisible();
  await expect(reloadedSlot).toHaveAttribute('aria-pressed', 'true');
}

test.describe('High-density any-time mobile and tablet behavior', () => {
  test('phone layout keeps dense any-time voting navigable without horizontal overflow', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });
    const participant = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'America/Toronto',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });

    try {
      const eventUrl = await createDenseAnyTimeEvent(organizer.page, 'Dense any-time phone');
      await participant.page.goto(eventUrl);
      await joinParticipantViaApi(participant.page, eventUrl, 'Dense mobile voter', 'America/Toronto');
      await participant.page.reload();

      await expect(participant.page.getByRole('heading', { name: 'Dense any-time phone' })).toBeVisible();
      await assertNoHorizontalOverflow(participant.page);
      await expect(participant.page.getByRole('button', { name: 'Previous day' })).toBeVisible();
      await expect(participant.page.getByRole('button', { name: 'Next day' })).toBeVisible();

      await participant.page.getByRole('button', { name: 'Next day' }).click();

      const slotButtons = participant.page
        .locator('[data-testid="availability-grid-surface"] button')
        .filter({ hasText: /\d{2}:\d{2}-\d{2}:\d{2}/ })
      const firstSlotButton = slotButtons.first();
      const secondSlotButton = slotButtons.nth(1);
      const saveResponsePromise = participant.page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          /\/api\/events\/[^/]+\/participants\/[^/]+\/availability$/.test(new URL(response.url()).pathname) &&
          response.status() === 200
      );
      await firstSlotButton.click();
      await secondSlotButton.click();
      await expect(firstSlotButton).toHaveAttribute('aria-pressed', 'true');
      await expect(secondSlotButton).toHaveAttribute('aria-pressed', 'true');
      await saveResponsePromise;
      await expectVotePersistsAfterReload(participant.page, { nextDayClicks: 1, slotIndex: 0 });
    } finally {
      await organizer.context.close().catch(() => undefined);
      await participant.context.close().catch(() => undefined);
    }
  });

  test('tablet layout keeps dense any-time voting usable with compact day navigation', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC',
      viewport: { width: 834, height: 1112 },
      isMobile: true,
      hasTouch: true
    });
    const participant = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'Europe/Berlin',
      viewport: { width: 834, height: 1112 },
      isMobile: true,
      hasTouch: true
    });

    try {
      const eventUrl = await createDenseAnyTimeEvent(organizer.page, 'Dense any-time tablet');
      await participant.page.goto(eventUrl);
      await joinParticipantViaApi(participant.page, eventUrl, 'Dense tablet voter', 'Europe/Berlin');
      await participant.page.reload();

      await expect(participant.page.getByRole('heading', { name: 'Dense any-time tablet' })).toBeVisible();
      await assertNoHorizontalOverflow(participant.page);
      await expect(participant.page.getByRole('button', { name: 'Mark all can make' })).toBeVisible();
      await expect(participant.page.getByRole('button', { name: 'Clear all' })).toBeVisible();

      await participant.page.getByRole('button', { name: 'Next day' }).click();

      const slotButton = participant.page
        .locator('[data-testid="availability-grid-surface"] button')
        .filter({ hasText: /\d{2}:\d{2}-\d{2}:\d{2}/ })
        .nth(1);
      const saveResponsePromise = participant.page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          /\/api\/events\/[^/]+\/participants\/[^/]+\/availability$/.test(new URL(response.url()).pathname) &&
          response.status() === 200
      );
      await slotButton.click();
      await expect(slotButton).toHaveAttribute('aria-pressed', 'true');
      await saveResponsePromise;
      await expectVotePersistsAfterReload(participant.page, { nextDayClicks: 1, slotIndex: 1 });
    } finally {
      await organizer.context.close().catch(() => undefined);
      await participant.context.close().catch(() => undefined);
    }
  });
});
