import type { Browser, BrowserContext, BrowserContextOptions, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
  errors: string[];
};

type CreatedEvent = {
  slug: string;
  organizerToken: string;
  eventUrl: string;
  shareUrl: string;
};

const TIMEZONES = [
  'America/Toronto',
  'America/Los_Angeles',
  'Europe/Berlin',
  'Europe/London',
  'Asia/Tokyo',
  'Asia/Kolkata',
  'Australia/Sydney'
] as const;

const BAD_TEXT_PATTERNS = [
  /Something went wrong/i,
  /An unexpected error occurred/i,
  /Worker threw exception/i,
  /Cloudflare Ray ID/i,
  /undefined is not an object/i,
  /Failed to fetch/i,
  /Load failed/i,
  /\uFFFD/,
  /NaN:NaN/
];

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
  const errors: string[] = [];
  page.on('pageerror', (error) => {
    errors.push(error.stack || error.message);
  });
  page.on('console', (message) => {
    if (message.type() === 'error') {
      const text = message.text();
      if (/^Failed to load resource: the server responded with a status of 400\b/.test(text)) {
        return;
      }
      errors.push(text);
    }
  });
  return { context, page, errors };
}

async function createEventFromUi(page: Page, title: string): Promise<CreatedEvent> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  const slotButtons = page.locator('button[title^="Start slot"]');
  await expect(slotButtons.first()).toBeVisible();
  const count = Math.min(await slotButtons.count(), 4);
  for (let i = 0; i < count; i += 1) {
    await slotButtons.nth(i).click();
  }
  const createResponsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
  );
  await page.getByRole('button', { name: 'Create event' }).click();
  const createResponse = await createResponsePromise;
  expect(createResponse.status()).toBe(201);
  const payload = (await createResponse.json()) as {
    slug: string;
    organizer_token: string;
  };
  return {
    slug: payload.slug,
    organizerToken: payload.organizer_token,
    eventUrl: await page.evaluate((slug) => `${window.location.origin}/e/${slug}`, payload.slug),
    shareUrl: await page.evaluate((slug) => `${window.location.origin}/s/${slug}`, payload.slug)
  };
}

async function expectCreateSuccessSurface(page: Page): Promise<void> {
  const readyHeading = page.getByRole('heading', { name: 'Event ready' });
  if (await readyHeading.isVisible().catch(() => false)) {
    await expect(readyHeading).toBeVisible();
    return;
  }
  await expect(
    page.getByText('Share the link with participants, then open the event to watch responses live.')
  ).toBeVisible({ timeout: 10_000 });
}

async function joinAndVoteThroughUi(page: Page, eventUrl: string, name: string, slotIndex: number): Promise<string> {
  await page.goto(eventUrl);
  await expect(page.getByPlaceholder('Your name')).toBeVisible();
  await page.getByPlaceholder('Your name').fill(name);
  const slotButton = page
    .locator('[data-testid="availability-grid-surface"] button')
    .filter({ hasText: /\d{2}:\d{2}-\d{2}:\d{2}/ })
    .nth(slotIndex);
  await slotButton.scrollIntoViewIfNeeded();
  const label = (await slotButton.innerText()).match(/\d{2}:\d{2}-\d{2}:\d{2}/)?.[0];
  expect(label).toBeTruthy();
  const savePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      /\/api\/events\/[^/]+\/participants\/[^/]+\/availability$/.test(new URL(response.url()).pathname) &&
      response.status() === 200
  );
  await slotButton.click();
  await savePromise;
  await expect(page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 5000 });
  return label || '';
}

async function bulkCreateParticipantsAndVotes(
  page: Page,
  slug: string,
  totalParticipants: number,
  seedUiParticipants: number
): Promise<void> {
  const remaining = totalParticipants - seedUiParticipants;
  if (remaining <= 0) {
    return;
  }
  await page.evaluate(async ({ eventSlug, remainingCount, timezones }) => {
    const eventResponse = await fetch(`/api/events/${eventSlug}`);
    if (!eventResponse.ok) {
      throw new Error(`Failed to read event view: ${eventResponse.status}`);
    }
    const eventPayload = (await eventResponse.json()) as {
      slots: Array<{ slot_start_utc: string }>;
    };
    const slotStarts = eventPayload.slots.map((slot) => slot.slot_start_utc);
    if (slotStarts.length === 0) {
      throw new Error('No event slots available for participant bulk seed');
    }

    for (let index = 0; index < remainingCount; index += 1) {
      const timezone = timezones[index % timezones.length];
      const joinResponse = await fetch(`/api/events/${eventSlug}/participants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Bulk voter ${index + 1}`,
          timezone
        })
      });
      if (!joinResponse.ok) {
        throw new Error(`Participant create failed: ${joinResponse.status}`);
      }
      const joinPayload = (await joinResponse.json()) as {
        id: string;
        edit_token: string;
      };

      const primaryIndex = index % slotStarts.length;
      const selectedSlots = [slotStarts[primaryIndex]];
      if (index % 3 === 0 && slotStarts.length > 1) {
        selectedSlots.push(slotStarts[(primaryIndex + 1) % slotStarts.length]);
      }
      const cannotMake = index % 5 === 0 && slotStarts.length > 2
        ? [slotStarts[(primaryIndex + 2) % slotStarts.length]]
        : [];

      const voteResponse = await fetch(`/api/events/${eventSlug}/participants/${joinPayload.id}/availability`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'X-Participant-Id': joinPayload.id, 'X-Edit-Token': joinPayload.edit_token },
        body: JSON.stringify({
          edit_token: joinPayload.edit_token,
          timezone,
          slot_start_utc: [...new Set(selectedSlots)],
          cannot_make_slot_start_utc: cannotMake
        })
      });
      if (!voteResponse.ok) {
        throw new Error(`Participant vote failed: ${voteResponse.status}`);
      }
    }
  }, {
    eventSlug: slug,
    remainingCount: remaining,
    timezones: [...TIMEZONES]
  });
}

async function getOrganizerView(page: Page, slug: string, organizerToken: string) {
  return page.evaluate(async ({ eventSlug, token }) => {
    const response = await fetch(`/api/events/${eventSlug}`, {
      headers: {
        'X-Organizer-Token': token
      }
    });
    if (!response.ok) {
      throw new Error(`Failed to load organizer view: ${response.status}`);
    }
    return response.json() as Promise<{
      participants: Array<{ id: string; name: string }>;
      heatmap: Array<{ count: number; available_count: number; cannot_make_count: number }>;
    }>;
  }, {
    eventSlug: slug,
    token: organizerToken
  });
}

async function finalizeEvent(page: Page): Promise<void> {
  const closeVotingButton = page.getByRole('button', { name: 'Close voting' }).first();
  await closeVotingButton.click();
  const checkbox = page.locator('input[type="checkbox"]').first();
  await expect(checkbox).toBeVisible();
  await checkbox.check();
  await page.getByRole('button', { name: 'Close voting and lock selected times' }).click();
  await expect(page.getByTestId('final-answer-card')).toBeVisible();
}

async function expectNoBrokenSurface(page: Page, label: string, errors: string[]): Promise<void> {
  await expect(page.getByRole('heading').first()).toBeVisible();
  const bodyText = await page.evaluate(() => document.body?.innerText || '');
  for (const pattern of BAD_TEXT_PATTERNS) {
    expect(bodyText, `${label}: matched broken text pattern ${pattern}`).not.toMatch(pattern);
  }
  expect(errors, `${label}: page/console errors`).toEqual([]);
}

async function assertGroupScenario(
  browser: Browser,
  participantCount: number
): Promise<void> {
  const api = new MockApiServer();
  const organizer = await createSession(browser, api);
  const desktopParticipant = await createSession(browser, api, { timezoneId: TIMEZONES[0] });
  const mobileParticipant = await createSession(browser, api, {
    timezoneId: TIMEZONES[1],
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true
  });
  const tabletParticipant = await createSession(browser, api, {
    timezoneId: TIMEZONES[2],
    viewport: { width: 834, height: 1194 },
    isMobile: true,
    hasTouch: true
  });

  try {
    const created = await createEventFromUi(organizer.page, `Group realism ${participantCount}`);
    await expectCreateSuccessSurface(organizer.page);

    await organizer.page.goto(created.eventUrl);
    await expect(organizer.page.getByRole('heading', { name: `Group realism ${participantCount}` })).toBeVisible();

    const desktopSlot = await joinAndVoteThroughUi(desktopParticipant.page, created.eventUrl, 'Desktop voter', 0);
    await desktopParticipant.page.reload();
    await expect(
      desktopParticipant.page
        .locator('[data-testid="availability-grid-surface"] button')
        .filter({ hasText: desktopSlot })
        .first()
    ).toHaveAttribute('aria-pressed', 'true');

    const mobileSlot = await joinAndVoteThroughUi(mobileParticipant.page, created.eventUrl, 'Mobile voter', 1);
    await mobileParticipant.page.reload();
    await expect(
      mobileParticipant.page
        .locator('[data-testid="availability-grid-surface"] button')
        .filter({ hasText: mobileSlot })
        .first()
    ).toHaveAttribute('aria-pressed', 'true');

    const tabletSlot = await joinAndVoteThroughUi(tabletParticipant.page, created.eventUrl, 'Tablet voter', 2);
    await tabletParticipant.page.reload();
    await expect(
      tabletParticipant.page
        .locator('[data-testid="availability-grid-surface"] button')
        .filter({ hasText: tabletSlot })
        .first()
    ).toHaveAttribute('aria-pressed', 'true');

    await bulkCreateParticipantsAndVotes(organizer.page, created.slug, participantCount, 3);

    await organizer.page.reload();
    await expect(organizer.page.getByTestId('availability-grid-surface')).toBeVisible();
    await expectNoBrokenSurface(organizer.page, `organizer-open-${participantCount}`, organizer.errors);
    await expectNoBrokenSurface(desktopParticipant.page, `desktop-participant-${participantCount}`, desktopParticipant.errors);
    await expectNoBrokenSurface(mobileParticipant.page, `mobile-participant-${participantCount}`, mobileParticipant.errors);
    await expectNoBrokenSurface(tabletParticipant.page, `tablet-participant-${participantCount}`, tabletParticipant.errors);

    const organizerView = await getOrganizerView(organizer.page, created.slug, created.organizerToken);
    expect(organizerView.participants.length).toBe(participantCount);
    expect(
      organizerView.heatmap.some((slot) => (slot.count || 0) > 0 || (slot.available_count || 0) > 0),
      'heatmap should reflect participant votes'
    ).toBeTruthy();

    await finalizeEvent(organizer.page);
    await expectNoBrokenSurface(organizer.page, `organizer-locked-${participantCount}`, organizer.errors);

    const freshMobile = await createSession(browser, api, {
      timezoneId: 'America/Toronto',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });
    try {
      await freshMobile.page.goto(created.shareUrl);
      await expect(freshMobile.page.getByTestId('final-answer-card')).toBeVisible();
      await expectNoBrokenSurface(freshMobile.page, `fresh-mobile-share-${participantCount}`, freshMobile.errors);
    } finally {
      await freshMobile.context.close().catch(() => undefined);
    }
  } finally {
    await tabletParticipant.context.close().catch(() => undefined);
    await mobileParticipant.context.close().catch(() => undefined);
    await desktopParticipant.context.close().catch(() => undefined);
    await organizer.context.close().catch(() => undefined);
  }
}

for (const participantCount of [3, 10, 20, 50]) {
  test(`group realism stays stable with ${participantCount} participants`, async ({ browser }) => {
    test.setTimeout(180_000);
    await assertGroupScenario(browser, participantCount);
  });
}
