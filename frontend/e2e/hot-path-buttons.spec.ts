import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

async function createSession(
  browser: Browser,
  api: MockApiServer,
  timezoneId: string,
  options?: { mobile?: boolean }
): Promise<Session> {
  const browserName = browser.browserType().name();
  const context = await browser.newContext(
    options?.mobile
      ? {
          locale: 'en-US',
          timezoneId,
          viewport: { width: 390, height: 844 },
          ...(browserName === 'firefox' ? {} : { isMobile: true }),
          hasTouch: true
        }
      : {
          locale: 'en-US',
          timezoneId
        }
  );
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('whenwemeet_locale', 'en');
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

async function createEventAndOpenOrganizer(page: Page, title: string): Promise<string> {
  await page.goto('/');
  const payload = await page.evaluate(async ({ eventTitle }) => {
    const res = await fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: eventTitle,
        event_type: 'recurring',
        event_timezone: 'UTC',
        allow_if_needed: true,
        slot_duration_minutes: 30,
        proposed_slots: [
          { weekday: 1, time: '08:30' },
          { weekday: 2, time: '08:30' },
          { weekday: 4, time: '08:30' }
        ]
      })
    });
    const text = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      body: text
    };
  }, { eventTitle: title });
  expect(payload.ok).toBeTruthy();
  const created = JSON.parse(payload.body || '{}');
  const slug = String(created.slug || '');
  const organizerToken = String(created.organizer_token || '');
  if (!slug || !organizerToken) {
    throw new Error('Failed to seed event');
  }
  await page.goto('/');
  await page.evaluate(({ eventSlug, token }) => {
    const key = `whenwemeet:org:${eventSlug}`;
    localStorage.setItem(key, token);
    const cookieKey = `${encodeURIComponent(key)}`;
    document.cookie = `${cookieKey}=${encodeURIComponent(token)}; Max-Age=${3650 * 24 * 60 * 60}; Path=/; SameSite=Lax`;
  }, { eventSlug: slug, token: organizerToken });
  await page.goto(`/e/${slug}`);
  return page.url();
}

async function openMobileSpecificTimes(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: /Pick specific times instead/i });
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.locator('button[title^="Start slot"]').first()).toBeVisible();
}

async function slotButtonByIndex(page: Page, index = 0) {
  const buttons = page.locator('[data-testid="availability-grid-surface"] button[aria-label]');
  const count = await buttons.count();
  let matched = -1;
  for (let i = 0; i < count; i += 1) {
    const label = (await buttons.nth(i).getAttribute('aria-label')) || '';
    if (!/\d{1,2}:\d{2}/.test(label)) {
      continue;
    }
    matched += 1;
    if (matched === index) {
      return buttons.nth(i);
    }
  }
  throw new Error(`No slot button found for index ${index}`);
}

test.describe('Hot-path button reliability @hot-path', () => {
  test('mobile create controls are active and complete event creation', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, 'UTC', { mobile: true });

    try {
      await session.page.goto('/');

      await session.page.getByLabel('Title').fill('Hot path mobile create');
      await openMobileSpecificTimes(session.page);
      const firstSlot = session.page.locator('button[title^="Start slot"]').first();
      await expect(firstSlot).toBeVisible();
      await expect(firstSlot).toHaveAttribute('data-selected', 'false');
      await firstSlot.click();
      await expect(firstSlot).toHaveAttribute('data-selected', 'true');

      const createEvent = session.page.getByRole('button', { name: 'Create event' });
      await expect(createEvent).toBeEnabled();
      await createEvent.click();

      await expect(session.page.getByRole('heading', { name: 'Event ready' })).toBeVisible();
      await expect(session.page.getByText('Share this link:')).toBeVisible();
      await expect(session.page.getByRole('link', { name: 'Open event', exact: true })).toBeVisible();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('organizer hot-path buttons stay reachable and execute current actions', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      const eventUrl = await createEventAndOpenOrganizer(organizer.page, 'Hot path organizer actions');
      const slug = new URL(eventUrl).pathname.split('/').filter(Boolean).at(-1);
      if (!slug) {
        throw new Error('Missing event slug');
      }

      await organizer.page.evaluate(async (eventSlug) => {
        await fetch(`/api/events/${eventSlug}/participants`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Waiting participant',
            timezone: 'UTC',
            anonymous: false
          })
        });
      }, slug);
      await organizer.page.reload();

      const sharePanel = organizer.page.getByTestId('organizer-share-panel');
      await expect(sharePanel).toBeVisible();
      const primaryShareAction = sharePanel.getByRole('button', { name: /Copy link|Share event|Share/i }).first();
      await expect(primaryShareAction).toBeEnabled();
      await expect(organizer.page.getByRole('button', { name: 'Close voting' })).toBeVisible();
      await expect(organizer.page.getByText('Event overview')).toBeVisible();
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('participant voting buttons are not no-ops: name gate, vote save, and brush toggle', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'UTC');

    try {
      const eventUrl = await createEventAndOpenOrganizer(organizer.page, 'Hot path participant actions');
      await participant.page.goto(eventUrl);

      await participant.page.getByTestId('availability-grid-surface').scrollIntoViewIfNeeded();
      const firstSlot = await slotButtonByIndex(participant.page, 0);
      await expect(firstSlot).toBeVisible();
      await expect(firstSlot).toBeDisabled();

      await participant.page.getByPlaceholder('Your name').fill('Yuki');
      await expect(firstSlot).toBeEnabled();
      await firstSlot.click();
      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 5000 });

      const cantMakeBrush = participant.page.getByRole('button', { name: "Can't make" });
      await expect(cantMakeBrush).toBeEnabled();
      await cantMakeBrush.click();
      await expect(cantMakeBrush).toHaveClass(/bg-rose-600/);
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });
});
