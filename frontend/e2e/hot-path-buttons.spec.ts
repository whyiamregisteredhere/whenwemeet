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

function extractFirstInteger(value: string | null): number {
  const match = value?.match(/(\d+)/);
  return match ? Number.parseInt(match[1], 10) : 0;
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
    const key = `commontime:org:${eventSlug}`;
    localStorage.setItem(key, token);
    const cookieKey = `ct_${encodeURIComponent(key)}`;
    document.cookie = `${cookieKey}=${encodeURIComponent(token)}; Max-Age=${3650 * 24 * 60 * 60}; Path=/; SameSite=Lax`;
  }, { eventSlug: slug, token: organizerToken });
  await page.goto(`/e/${slug}`);
  return page.url();
}

test.describe('Hot-path button reliability @hot-path', () => {
  test('mobile simple wizard buttons are active and complete event creation', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, 'UTC', { mobile: true });

    try {
      await session.page.goto('/');

      await session.page.getByLabel('Title').fill('Hot path mobile wizard');
      const toAvailability = session.page.getByRole('button', { name: 'Continue to availability' });
      await expect(toAvailability).toBeVisible();
      await expect(toAvailability).toBeEnabled();
      await toAvailability.click();

      await expect(session.page.getByText('Quick availability blocks')).toBeVisible();
      const selectedStarts = session.page.getByText(/Selected starts:\s*\d+/).first();
      const before = extractFirstInteger(await selectedStarts.textContent());

      const addBlock = session.page.getByRole('button', { name: 'Add block' });
      await expect(addBlock).toBeVisible();
      await expect(addBlock).toBeEnabled();
      await addBlock.click();

      const after = extractFirstInteger(await selectedStarts.textContent());
      expect(after).toBeGreaterThan(before);

      const toShare = session.page.getByRole('button', { name: 'Continue to share' });
      await expect(toShare).toBeEnabled();
      await toShare.click();
      await expect(session.page.getByText('Share prep before create')).toBeVisible();

      const createEvent = session.page.getByRole('button', { name: 'Create event' });
      await expect(createEvent).toBeEnabled();
      await createEvent.click();

      await expect(session.page.getByRole('heading', { name: 'Event ready' })).toBeVisible();
      await expect(session.page.getByRole('link', { name: 'Open event' })).toBeVisible();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('organizer hot-path buttons respect disabled/enabled states and execute actions', async ({ browser }) => {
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

      const shareEvent = organizer.page.getByRole('button', { name: 'Share event' });
      await expect(shareEvent).toBeEnabled();
      await shareEvent.click();
      await expect(organizer.page.getByRole('dialog', { name: 'Share event' })).toBeVisible();
      await organizer.page.getByRole('button', { name: 'Close' }).last().click();

      const sendNudge = organizer.page.getByRole('button', { name: 'Send nudge' });
      if (await sendNudge.isVisible().catch(() => false)) {
        await expect(sendNudge).toBeDisabled();

        await organizer.page.getByRole('button', { name: 'Save deadline' }).click();
        await expect(sendNudge).toBeEnabled();
        await sendNudge.click();
        await expect(organizer.page.getByText(/Reminder sent/i)).toBeVisible();
      } else {
        await expect(organizer.page.getByText('Event overview')).toBeVisible();
      }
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
      const firstSlot = participant.page.locator('[data-testid="availability-grid-surface"] button[aria-label]').first();
      await expect(firstSlot).toBeVisible();
      await firstSlot.click();
      await expect(participant.page.getByText('Name is required before selecting a time.')).toBeVisible();

      await participant.page.getByPlaceholder('Your name').fill('Yuki');
      await firstSlot.click();
      await expect(participant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });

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
