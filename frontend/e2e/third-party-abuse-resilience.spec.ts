import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
  errors: string[];
};

const BROKEN_TEXT_PATTERNS = [
  /Something went wrong/i,
  /An unexpected error occurred/i,
  /Worker threw exception/i,
  /undefined is not an object/i
];

async function createSession(browser: Browser, api: MockApiServer): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId: 'UTC'
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('whenwemeet_locale', 'en');
      delete (window as Window & { __whenwemeetXss?: unknown }).__whenwemeetXss;
    } catch {
      // Ignore localStorage setup issues in tests.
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

async function expectNoBrokenSurface(page: Page, errors: string[], label: string): Promise<void> {
  const text = await page.evaluate(() => document.body?.innerText || '');
  for (const pattern of BROKEN_TEXT_PATTERNS) {
    expect(text, `${label}: matched broken text ${pattern}`).not.toMatch(pattern);
  }
  expect(errors, `${label}: page/console errors`).toEqual([]);
  const xssFlag = await page.evaluate(() => Boolean((window as Window & { __whenwemeetXss?: unknown }).__whenwemeetXss));
  expect(xssFlag, `${label}: xss flag should stay false`).toBe(false);
}

async function createEvent(page: Page, title: string): Promise<{ slug: string; eventUrl: string; organizerToken: string }> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  const firstSlot = page.locator('button[title^="Start slot"]').first();
  await expect(firstSlot).toBeVisible();
  await firstSlot.click();
  const createResponsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
  );
  await page.getByRole('button', { name: 'Create event' }).click();
  const response = await createResponsePromise;
  expect(response.status()).toBe(201);
  const payload = (await response.json()) as { slug: string; organizer_token: string };
  return {
    slug: payload.slug,
    organizerToken: payload.organizer_token,
    eventUrl: await page.evaluate((slug) => `${window.location.origin}/e/${slug}`, payload.slug)
  };
}

async function joinParticipant(
  page: Page,
  eventUrl: string,
  name: string
): Promise<{ participantId: string; editToken: string }> {
  await page.goto(eventUrl);
  const slug = new URL(eventUrl).pathname.split('/').filter(Boolean).at(-1);
  if (!slug) {
    throw new Error('Missing event slug');
  }
  return page.evaluate(async ({ eventSlug, participantName }) => {
    const joinResponse = await fetch(`/api/events/${eventSlug}/participants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: participantName,
        timezone: 'UTC'
      })
    });
    if (!joinResponse.ok) {
      throw new Error(`Join failed: ${joinResponse.status}`);
    }
    const joinPayload = await joinResponse.json() as { id: string; edit_token: string };

    const eventResponse = await fetch(`/api/events/${eventSlug}`);
    if (!eventResponse.ok) {
      throw new Error(`Event fetch failed: ${eventResponse.status}`);
    }
    const eventPayload = await eventResponse.json() as { slots: Array<{ slot_start_utc: string }> };
    const firstSlot = eventPayload.slots[0]?.slot_start_utc;
    if (!firstSlot) {
      throw new Error('No slot available for participant vote');
    }

    const voteResponse = await fetch(`/api/events/${eventSlug}/participants/${joinPayload.id}/availability`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Participant-Id': joinPayload.id, 'X-Edit-Token': joinPayload.edit_token },
      body: JSON.stringify({
        edit_token: joinPayload.edit_token,
        timezone: 'UTC',
        slot_start_utc: [firstSlot]
      })
    });
    if (!voteResponse.ok) {
      throw new Error(`Vote failed: ${voteResponse.status}`);
    }

    window.localStorage.setItem(
      `whenwemeet:participant:${eventSlug}`,
      JSON.stringify({
        participantId: joinPayload.id,
        editToken: joinPayload.edit_token
      })
    );

    return {
      participantId: joinPayload.id,
      editToken: joinPayload.edit_token
    };
  }, {
    eventSlug: slug,
    participantName: name
  });
}

test.describe('Third-party abuse resilience', () => {
  test('malicious event title is rendered as text and does not execute script', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api);
    const hostileTitle = `<img src=x onerror="window.__whenwemeetXss=1"> title`;

    try {
      const created = await createEvent(organizer.page, hostileTitle);
      await organizer.page.goto(created.eventUrl);
      await expect(organizer.page.getByRole('heading', { name: hostileTitle })).toBeVisible();
      await expectNoBrokenSurface(organizer.page, organizer.errors, 'hostile-title');
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('malicious participant name is shown as text and does not execute script', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api);
    const participant = await createSession(browser, api);
    const hostileName = `<svg/onload=window.__whenwemeetXss=1>Guest`;

    try {
      const created = await createEvent(organizer.page, 'Participant injection');
      await joinParticipant(participant.page, created.eventUrl, hostileName);
      await organizer.page.goto(created.eventUrl);
      const organizerView = await organizer.page.evaluate(async ({ slug, organizerToken }) => {
        const response = await fetch(`/api/events/${slug}`, {
          headers: {
            'X-Organizer-Token': organizerToken
          }
        });
        if (!response.ok) {
          throw new Error(`Organizer event fetch failed: ${response.status}`);
        }
        return response.json() as Promise<{ participants: Array<{ name: string }> }>;
      }, {
        slug: created.slug,
        organizerToken: created.organizerToken
      });
      expect(organizerView.participants.some((participant) => participant.name.includes('Guest'))).toBe(true);
      await expectNoBrokenSurface(organizer.page, organizer.errors, 'hostile-participant-name-organizer');
      await expectNoBrokenSurface(participant.page, participant.errors, 'hostile-participant-name-participant');
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('outsider cannot lock event or overwrite another participant availability', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api);
    const participantA = await createSession(browser, api);
    const participantB = await createSession(browser, api);
    const outsider = await createSession(browser, api);

    try {
      const created = await createEvent(organizer.page, 'Unauthorized abuse');
      const credsA = await joinParticipant(participantA.page, created.eventUrl, 'Alpha');
      const credsB = await joinParticipant(participantB.page, created.eventUrl, 'Beta');
      await outsider.page.goto('/');

      const eventView = await outsider.page.evaluate(async ({ slug, organizerToken }) => {
        const eventResponse = await fetch(`/api/events/${slug}`, {
          headers: {
            'X-Organizer-Token': organizerToken
          }
        });
        return eventResponse.json() as Promise<{ slots: Array<{ slot_start_utc: string }> }>;
      }, {
        slug: created.slug,
        organizerToken: created.organizerToken
      });
      const firstSlot = eventView.slots[0]?.slot_start_utc;
      expect(firstSlot).toBeTruthy();

      const unauthorizedLock = await outsider.page.evaluate(async ({ slug, slotStart }) => {
        const response = await fetch(`/api/events/${slug}/lock`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Organizer-Token': 'fake-token' },
          body: JSON.stringify({
            organizer_token: 'fake-token',
            slot_start_utc_list: [slotStart]
          })
        });
        return { status: response.status, body: await response.text() };
      }, {
        slug: created.slug,
        slotStart: firstSlot
      });
      expect(unauthorizedLock.status).toBe(401);

      const unauthorizedVoteOverwrite = await outsider.page.evaluate(async ({ slug, participantId, slotStart }) => {
        const response = await fetch(`/api/events/${slug}/participants/${participantId}/availability`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Participant-Id': participantId, 'X-Edit-Token': 'fake-edit-token' },
          body: JSON.stringify({
            edit_token: 'fake-edit-token',
            timezone: 'UTC',
            slot_start_utc: [slotStart]
          })
        });
        return { status: response.status, body: await response.text() };
      }, {
        slug: created.slug,
        participantId: credsB.participantId,
        slotStart: firstSlot
      });
      expect(unauthorizedVoteOverwrite.status).toBe(401);

      const validParticipantStillWorks = await participantA.page.evaluate(async ({ slug, participantId, editToken, slotStart }) => {
        const response = await fetch(`/api/events/${slug}/participants/${participantId}/availability`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Participant-Id': participantId, 'X-Edit-Token': editToken },
          body: JSON.stringify({
            edit_token: editToken,
            timezone: 'UTC',
            slot_start_utc: [slotStart]
          })
        });
        return response.status;
      }, {
        slug: created.slug,
        participantId: credsA.participantId,
        editToken: credsA.editToken,
        slotStart: firstSlot
      });
      expect(validParticipantStillWorks).toBe(200);
    } finally {
      await outsider.context.close().catch(() => undefined);
      await participantB.context.close().catch(() => undefined);
      await participantA.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('passcode and malformed create misuse return clean errors instead of broken surfaces', async ({ browser }) => {
    const api = new MockApiServer();
    const outsider = await createSession(browser, api);

    try {
      await outsider.page.goto('/');
      const seededSlug = await outsider.page.evaluate(async () => {
        const createResponse = await fetch('/api/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: 'Passcode abuse',
            event_type: 'one_time',
            event_timezone: 'UTC',
            access_passcode: 'secret123',
            slot_duration_minutes: 30,
            proposed_slots: [{ date: '2026-01-05', time: '09:00' }]
          })
        });
        const payload = await createResponse.json() as { slug: string };
        return payload.slug;
      });

      const invalidJoin = await outsider.page.evaluate(async (slug) => {
        const response = await fetch(`/api/events/${slug}/participants`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Intruder',
            timezone: 'UTC',
            access_passcode: 'wrong-pass'
          })
        });
        return { status: response.status, body: await response.text() };
      }, seededSlug);
      expect(invalidJoin.status).toBe(400);
      expect(invalidJoin.body).toContain('invalid access_passcode');

      const malformedCreate = await outsider.page.evaluate(async () => {
        const response = await fetch('/api/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: 'Malformed',
            event_type: 'one_time',
            event_timezone: 'UTC',
            slot_duration_minutes: 30,
            proposed_slots: []
          })
        });
        return { status: response.status, body: await response.text() };
      });
      expect(malformedCreate.status).toBe(400);
      expect(malformedCreate.body).toContain('At least one proposed slot is required');

      await outsider.page.goto(`/e/${seededSlug}`);
      await expect(outsider.page.getByRole('heading', { name: 'Passcode abuse' })).toBeVisible();
      await expectNoBrokenSurface(outsider.page, outsider.errors, 'passcode-abuse-page');
    } finally {
      await outsider.context.close().catch(() => undefined);
    }
  });
});
