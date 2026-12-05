import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

type SeededEvent = {
  slug: string;
  organizerToken: string;
  eventUrl: string;
  title: string;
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
      // Ignore local storage failures in test setup.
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

async function setOrganizerAuth(page: Page, slug: string, organizerToken: string): Promise<void> {
  await page.goto('/');
  await page.evaluate(({ eventSlug, token }) => {
    const key = `whenwemeet:org:${eventSlug}`;
    localStorage.setItem(key, token);
    const cookieKey = `${encodeURIComponent(key)}`;
    document.cookie = `${cookieKey}=${encodeURIComponent(token)}; Max-Age=${3650 * 24 * 60 * 60}; Path=/; SameSite=Lax`;
  }, { eventSlug: slug, token: organizerToken });
  await page.context().setExtraHTTPHeaders({
    'X-Organizer-Token': organizerToken
  });
}

async function createEventAndOpenOrganizer(page: Page, title: string): Promise<SeededEvent> {
  await page.goto('/');
  const payload = await page.evaluate(async ({ eventTitle }) => {
    const res = await fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: eventTitle,
        event_type: 'one_time',
        event_timezone: 'America/Toronto',
        allow_if_needed: true,
        slot_duration_minutes: 30,
        proposed_slots: [
          { date: '2026-01-05', time: '09:00' },
          { date: '2026-01-05', time: '09:30' },
          { date: '2026-01-06', time: '09:00' }
        ]
      })
    });
    const text = await res.text();
    return {
      ok: res.ok,
      body: text
    };
  }, { eventTitle: title });
  expect(payload.ok).toBeTruthy();
  const created = JSON.parse(payload.body || '{}');
  const slug = String(created.slug || '');
  const organizerToken = String(created.organizer_token || '');
  expect(slug).toBeTruthy();
  expect(organizerToken).toBeTruthy();

  await setOrganizerAuth(page, slug, organizerToken);
  await page.goto(`/e/${slug}`);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();

  return {
    slug,
    organizerToken,
    eventUrl: page.url(),
    title
  };
}

async function waitForEventPage(page: Page, title: string): Promise<void> {
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
}

async function slotButtonByIndex(page: Page, index = 0) {
  const primaryButtons = page.getByRole('grid', { name: 'Availability grid' }).locator('button');
  const fallbackButtons = page.locator('[data-testid="availability-grid-surface"] button');
  const buttons = (await primaryButtons.count()) > 0 ? primaryButtons : fallbackButtons;
  const count = await buttons.count();
  let matched = -1;
  for (let i = 0; i < count; i += 1) {
    const label = ((await buttons.nth(i).getAttribute('aria-label')) || (await buttons.nth(i).getAttribute('title')) || '').trim();
    const text = ((await buttons.nth(i).textContent()) || '').trim();
    if (!/\d{1,2}:\d{2}/.test(label) && !/\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}/.test(text)) {
      continue;
    }
    matched += 1;
    if (matched === index) {
      return buttons.nth(i);
    }
  }
  throw new Error(`No slot button found for index ${index}`);
}

async function createParticipantVote(page: Page, eventUrl: string, name: string): Promise<void> {
  await page.goto(eventUrl);
  await page.getByPlaceholder('Your name').fill(name);
  await (await slotButtonByIndex(page, 0)).click();
  await expect(page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible();
}

async function finalizeWithFirstSlot(page: Page, slug: string, organizerToken: string): Promise<void> {
  await page.evaluate(async ({ eventSlug, token }) => {
    const eventResponse = await fetch(`/api/events/${eventSlug}`, {
      headers: { 'X-Organizer-Token': token }
    });
    if (!eventResponse.ok) {
      throw new Error(`Failed to load event before finalize: ${eventResponse.status}`);
    }
    const eventPayload = (await eventResponse.json()) as { slots?: Array<{ slot_start_utc: string }> };
    const firstSlot = eventPayload.slots?.[0]?.slot_start_utc;
    if (!firstSlot) {
      throw new Error('No slot available to finalize');
    }
    const lockResponse = await fetch(`/api/events/${eventSlug}/lock`, {
      method: 'POST',
      headers: {
        'X-Organizer-Token': token,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': `visibility-lock:${eventSlug}:${firstSlot}`
      },
      body: JSON.stringify({
        organizer_token: token,
        slot_start_utc_list: [firstSlot]
      })
    });
    if (!lockResponse.ok) {
      throw new Error(`Failed to finalize event: ${lockResponse.status}`);
    }
  }, { eventSlug: slug, token: organizerToken });
}

function assertOrganizerOpenSurface(page: Page) {
  return Promise.all([
    expect(page.getByTestId('organizer-share-panel')).toBeVisible(),
    expect(page.getByText('Event overview', { exact: true })).toBeVisible(),
    // The only saved event is this one, so the list would add nothing.
    expect(page.getByText('Your events', { exact: false })).toHaveCount(0),
    expect(page.getByTestId('slot-voters-panel')).toBeVisible(),
    expect(page.getByRole('button', { name: 'Close voting' })).toBeVisible(),
    expect(page.getByLabel('Event name')).toBeVisible(),
    expect(page.getByText('My votes', { exact: true })).toHaveCount(0)
  ]);
}

function assertOrganizerLockedSurface(page: Page) {
  return Promise.all([
    expect(page.getByTestId('final-answer-card')).toBeVisible(),
    expect(page.getByRole('button', { name: 'Share final answer' })).toBeVisible(),
    expect(page.getByRole('button', { name: 'Copy answer link' })).toBeVisible(),
    expect(page.getByRole('link', { name: 'Add to calendar' })).toBeVisible(),
    expect(page.getByText('Inspect original votes', { exact: true })).toBeVisible(),
    expect(page.getByText('Event overview', { exact: true })).toHaveCount(0),
    expect(page.getByText('Your events', { exact: false })).toHaveCount(0),
    expect(page.getByText('Reminder tools', { exact: true })).toHaveCount(0),
    expect(page.getByText('Slot voters', { exact: true })).toHaveCount(0),
    expect(page.getByLabel('Event name')).toHaveCount(0),
    expect(page.getByRole('button', { name: 'Close voting' })).toHaveCount(0),
    expect(page.getByRole('button', { name: /Share final answer PNG/i })).toHaveCount(0)
  ]);
}

function assertParticipantOpenSurface(page: Page, options?: { mobile?: boolean }) {
  return Promise.all([
    expect(page.getByPlaceholder('Your name')).toBeVisible(),
    options?.mobile
      ? expect(page.getByText(/Tap any time slot to cycle through/)).toBeVisible()
      : expect(page.getByText('Paint vote type', { exact: true })).toBeVisible(),
    options?.mobile
      ? expect(page.getByText('More options', { exact: true })).toBeVisible()
      : expect(page.getByText('More options', { exact: true })).toHaveCount(0),
    expect(page.getByText('Anonymous voting', { exact: true })).toHaveCount(0),
    expect(page.getByText('Plan your own', { exact: true })).toHaveCount(0),
    expect(page.getByText('Your events', { exact: false })).toHaveCount(0),
    expect(page.getByText('Event overview', { exact: true })).toHaveCount(0),
    expect(page.getByTestId('organizer-share-panel')).toHaveCount(0),
    expect(page.getByTestId('slot-voters-panel')).toHaveCount(0),
    expect(page.getByRole('button', { name: 'Close voting' })).toHaveCount(0),
    expect(page.getByLabel('Event name')).toHaveCount(0)
  ]);
}

function assertParticipantLockedSurface(page: Page) {
  return Promise.all([
    expect(page.getByTestId('final-answer-card')).toBeVisible(),
    expect(page.getByText('Inspect original votes', { exact: true })).toBeVisible(),
    expect(page.getByText('My votes', { exact: true })).toHaveCount(0),
    expect(page.getByText('Your events', { exact: false })).toHaveCount(0),
    expect(page.getByText('Event overview', { exact: true })).toHaveCount(0),
    expect(page.getByTestId('organizer-share-panel')).toHaveCount(0),
    expect(page.getByTestId('slot-voters-panel')).toHaveCount(0),
    expect(page.getByRole('button', { name: 'Close voting' })).toHaveCount(0),
    expect(page.getByLabel('Event name')).toHaveCount(0)
  ]);
}

test.describe('Event role/state visibility matrix @controls', () => {
  test('desktop keeps only relevant controls for organizer and voter in open and locked states', async ({ browser }) => {
    test.setTimeout(120_000);

    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');

    try {
      const seeded = await createEventAndOpenOrganizer(organizer.page, 'Visibility matrix desktop');

      await organizer.page.goto(`/e/${seeded.slug}`);
      await waitForEventPage(organizer.page, seeded.title);
      await assertOrganizerOpenSurface(organizer.page);

      await participant.page.goto(seeded.eventUrl);
      await waitForEventPage(participant.page, seeded.title);
      await assertParticipantOpenSurface(participant.page, { mobile: false });
      await createParticipantVote(participant.page, seeded.eventUrl, 'Desktop voter');

      await finalizeWithFirstSlot(organizer.page, seeded.slug, seeded.organizerToken);

      await organizer.page.goto(`/e/${seeded.slug}`);
      await waitForEventPage(organizer.page, seeded.title);
      await assertOrganizerLockedSurface(organizer.page);

      await participant.page.goto(seeded.eventUrl);
      await waitForEventPage(participant.page, seeded.title);
      await assertParticipantLockedSurface(participant.page);
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('mobile keeps only relevant controls for organizer and voter in open and locked states', async ({ browser }) => {
    test.setTimeout(120_000);

    const api = new MockApiServer();
    const organizerDesktop = await createSession(browser, api, 'UTC');
    const organizerMobile = await createSession(browser, api, 'UTC', { mobile: true });
    const participantMobile = await createSession(browser, api, 'America/Toronto', { mobile: true });

    try {
      const seeded = await createEventAndOpenOrganizer(organizerDesktop.page, 'Visibility matrix mobile');
      await setOrganizerAuth(organizerMobile.page, seeded.slug, seeded.organizerToken);

      await organizerMobile.page.goto(seeded.eventUrl);
      await waitForEventPage(organizerMobile.page, seeded.title);
      await assertOrganizerOpenSurface(organizerMobile.page);

      await participantMobile.page.goto(seeded.eventUrl);
      await waitForEventPage(participantMobile.page, seeded.title);
      await assertParticipantOpenSurface(participantMobile.page, { mobile: true });
      await createParticipantVote(participantMobile.page, seeded.eventUrl, 'Mobile voter');

      await finalizeWithFirstSlot(organizerDesktop.page, seeded.slug, seeded.organizerToken);

      await organizerMobile.page.goto(seeded.eventUrl);
      await waitForEventPage(organizerMobile.page, seeded.title);
      await assertOrganizerLockedSurface(organizerMobile.page);

      await participantMobile.page.goto(seeded.eventUrl);
      await waitForEventPage(participantMobile.page, seeded.title);
      await assertParticipantLockedSurface(participantMobile.page);
    } finally {
      await participantMobile.context.close().catch(() => undefined);
      await organizerMobile.context.close().catch(() => undefined);
      await organizerDesktop.context.close().catch(() => undefined);
    }
  });
});
