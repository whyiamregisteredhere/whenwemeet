import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type { BrowserContext, Page, TestInfo } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

const FIXED_NOW = Date.UTC(2026, 0, 15, 12, 0, 0);
const OUT_DIR = process.env.UIUX_OUT_DIR
  ? resolve(process.cwd(), process.env.UIUX_OUT_DIR)
  : resolve(process.cwd(), '..', '.cache', 'uiux-catalog', 'growth-surface-matrix');

type CreatedEvent = {
  slug: string;
  organizerToken: string;
};

type ParticipantCreds = {
  participantId: string;
  editToken: string;
};

type EventViewPayload = {
  slots: Array<{ slot_start_utc: string }>;
};

async function stabilize(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
        caret-color: transparent !important;
      }
    `
  }).catch(() => undefined);
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }).catch(() => undefined);
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(80);
}

async function clearClientState(page: Page): Promise<void> {
  await page.context().clearCookies();
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    try {
      window.localStorage.clear();
      window.sessionStorage.clear();
    } catch {
      // ignore storage failures
    }
  });
}

async function waitForParticipantSurface(page: Page, title: string): Promise<void> {
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  const strongSignals = [
    page.getByText('Vote in your local time by default.').first(),
    page.getByText('Planning mode').first(),
    page.locator('[data-testid="vote-save-status"][data-state="saved"]').first(),
    page.getByText('Your timezone').first()
  ];

  for (const locator of strongSignals) {
    if (await locator.isVisible().catch(() => false)) {
      return;
    }
  }

  await Promise.any(
    strongSignals.map((locator) =>
      locator.waitFor({
        state: 'visible',
        timeout: 8000
      })
    )
  );
}

async function waitForLockedOrganizerSurface(page: Page, title: string): Promise<void> {
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByTestId('final-answer-card')).toBeVisible();
  await expect(page.getByTestId('organizer-share-panel')).toBeVisible();
  await expect(page.getByText('Failed to fetch')).toHaveCount(0);
}

async function shot(page: Page, testInfo: TestInfo, fileName: string): Promise<void> {
  const projectDir = join(OUT_DIR, testInfo.project.name);
  await mkdir(projectDir, { recursive: true });
  await stabilize(page);
  await page.screenshot({
    path: join(projectDir, fileName),
    fullPage: true
  });
}

async function seedPageContext(context: BrowserContext): Promise<void> {
  await context.addInitScript((fixedNow) => {
    try {
      window.localStorage.setItem('whenwemeet_locale', 'en');
      window.localStorage.setItem('whenwemeet_theme', 'light');
    } catch {
      // ignore storage failures
    }

    const RealDate = Date;
    class MockDate extends RealDate {
      constructor(...args: ConstructorParameters<typeof Date>) {
        if (args.length === 0) {
          super(fixedNow);
          return;
        }
        super(...args);
      }

      static now() {
        return fixedNow;
      }
    }
    MockDate.parse = RealDate.parse;
    MockDate.UTC = RealDate.UTC;
    Object.defineProperty(window, 'Date', {
      configurable: true,
      value: MockDate
    });

    Object.defineProperty(window, 'EventSource', {
      configurable: true,
      value: undefined
    });

    const nativeMatchMedia =
      typeof window.matchMedia === 'function' ? window.matchMedia.bind(window) : null;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => {
        const nativeResult = nativeMatchMedia ? nativeMatchMedia(query) : null;
        const forcedColorSchemeMatch = query.includes('prefers-color-scheme')
          ? query.includes('light')
          : undefined;
        const matches = forcedColorSchemeMatch ?? nativeResult?.matches ?? false;
        return {
          matches,
          media: query,
          onchange: null,
          addListener: nativeResult?.addListener?.bind(nativeResult) || (() => undefined),
          removeListener: nativeResult?.removeListener?.bind(nativeResult) || (() => undefined),
          addEventListener: nativeResult?.addEventListener?.bind(nativeResult) || (() => undefined),
          removeEventListener: nativeResult?.removeEventListener?.bind(nativeResult) || (() => undefined),
          dispatchEvent: nativeResult?.dispatchEvent?.bind(nativeResult) || (() => false)
        };
      }
    });
  }, FIXED_NOW);
}

async function saveOrganizerToken(page: Page, slug: string, organizerToken: string): Promise<void> {
  await page.goto('/');
  await page.evaluate(({ eventSlug, token }) => {
    const key = `whenwemeet:org:${eventSlug}`;
    window.localStorage.setItem(key, token);
    const cookieKey = `${encodeURIComponent(key)}`;
    document.cookie = `${cookieKey}=${encodeURIComponent(token)}; Max-Age=${3650 * 24 * 60 * 60}; Path=/; SameSite=Lax`;
  }, { eventSlug: slug, token: organizerToken });
}

function isMobileProject(testInfo: TestInfo): boolean {
  return /mobile|iphone|pixel|safari/i.test(testInfo.project.name);
}

async function createRecurringEvent(page: Page, title: string): Promise<CreatedEvent> {
  return page.evaluate(async ({ eventTitle }) => {
    const response = await fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: eventTitle,
        event_type: 'recurring',
        event_timezone: 'America/Toronto',
        slot_duration_minutes: 30,
        proposed_slots: [
          { weekday: 1, time: '08:30' },
          { weekday: 1, time: '09:00' },
          { weekday: 3, time: '08:30' },
          { weekday: 5, time: '09:00' }
        ]
      })
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`createRecurringEvent failed: ${response.status} ${text}`);
    }
    const payload = JSON.parse(text || '{}') as { slug: string; organizer_token: string };
    return { slug: payload.slug, organizerToken: payload.organizer_token };
  }, { eventTitle: title });
}

async function getEventView(page: Page, slug: string, organizerToken?: string): Promise<EventViewPayload> {
  return page.evaluate(async ({ eventSlug, token }) => {
    const headers: Record<string, string> = {};
    if (token) {
      headers['X-Organizer-Token'] = token;
    }
    const response = await fetch(`/api/events/${eventSlug}`, { headers });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`getEventView failed: ${response.status} ${text}`);
    }
    return JSON.parse(text || '{}') as EventViewPayload;
  }, { eventSlug: slug, token: organizerToken });
}

async function createParticipant(page: Page, slug: string, name: string, timezone = 'America/Toronto'): Promise<ParticipantCreds> {
  return page.evaluate(async ({ eventSlug, participantName, participantTimezone }) => {
    const response = await fetch(`/api/events/${eventSlug}/participants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: participantName,
        timezone: participantTimezone
      })
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`createParticipant failed: ${response.status} ${text}`);
    }
    const payload = JSON.parse(text || '{}') as { id: string; edit_token: string };
    return {
      participantId: payload.id,
      editToken: payload.edit_token
    };
  }, { eventSlug: slug, participantName: name, participantTimezone: timezone });
}

async function voteSlots(
  page: Page,
  slug: string,
  participant: ParticipantCreds,
  slotStartsUTC: string[],
  timezone = 'America/Toronto'
): Promise<void> {
  await page.evaluate(async ({ eventSlug, participantId, editToken, participantTimezone, slots }) => {
    const response = await fetch(`/api/events/${eventSlug}/participants/${participantId}/availability`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'X-Participant-Id': participantId, 'X-Edit-Token': editToken },
      body: JSON.stringify({
        edit_token: editToken,
        timezone: participantTimezone,
        slot_start_utc: slots
      })
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`voteSlots failed: ${response.status} ${text}`);
    }
  }, {
    eventSlug: slug,
    participantId: participant.participantId,
    editToken: participant.editToken,
    participantTimezone: timezone,
    slots: slotStartsUTC
  });
}

async function finalizeEvent(page: Page, slug: string, organizerToken: string, slotStartsUTC: string[]): Promise<void> {
  await page.evaluate(async ({ eventSlug, token, slots }) => {
    const response = await fetch(`/api/events/${eventSlug}/lock`, {
      method: 'POST',
      headers: {
        'X-Organizer-Token': token,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': `matrix:${eventSlug}:${slots.join(',') || 'none'}`
      },
      body: JSON.stringify({
        organizer_token: token,
        slot_start_utc_list: slots
      })
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`finalizeEvent failed: ${response.status} ${text}`);
    }
  }, { eventSlug: slug, token: organizerToken, slots: slotStartsUTC });
}

test.describe('growth surface screenshot matrix', () => {
  test.beforeEach(async ({ context }) => {
    await seedPageContext(context);
  });

  test('captures promo, share, and final-answer surfaces', async ({ page, context }, testInfo) => {
    test.setTimeout(180_000);
    const api = new MockApiServer({ nowMs: FIXED_NOW });
    await api.install(context);

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const openEvent = await createRecurringEvent(page, 'Global team sync');
    const lockedEvent = await createRecurringEvent(page, 'Final answer demo');

    const lockedView = await getEventView(page, lockedEvent.slug, lockedEvent.organizerToken);
    const lockedParticipant = await createParticipant(page, lockedEvent.slug, 'Alex');
    await voteSlots(page, lockedEvent.slug, lockedParticipant, lockedView.slots.slice(0, 2).map((slot) => slot.slot_start_utc));
    await finalizeEvent(page, lockedEvent.slug, lockedEvent.organizerToken, [lockedView.slots[0].slot_start_utc]);

    await page.goto('/about');
    await expect(page).toHaveURL(/\/why-whenwemeet$/);
    await expect(page.getByText('Why whenwemeet.io')).toBeVisible();
    await shot(page, testInfo, '01-promo-homepage.png');

    await page.goto(`/s/${openEvent.slug}`);
    await expect(page.getByRole('heading', { name: 'Global team sync' })).toBeVisible();
    await shot(page, testInfo, '02-share-open-page.png');

    await page.goto(`/s/${lockedEvent.slug}`);
    await expect(page.getByRole('heading', { name: 'Final answer demo' })).toBeVisible();
    await expect(page.getByTestId('final-answer-card')).toBeVisible();
    await shot(page, testInfo, '03-share-locked-final-answer-page.png');

    await saveOrganizerToken(page, lockedEvent.slug, lockedEvent.organizerToken);
    await page.goto(`/e/${lockedEvent.slug}`);
    await waitForLockedOrganizerSurface(page, 'Final answer demo');
    await shot(page, testInfo, '04-organizer-locked-final-answer.png');

    await clearClientState(page);
    await page.goto(`/e/${lockedEvent.slug}`);
    await expect(page.getByTestId('final-answer-card')).toBeVisible();
    await shot(page, testInfo, '05-participant-locked-final-answer.png');
  });

  test('captures participant mobile simple and advanced states', async ({ page, context }, testInfo) => {
    test.skip(!isMobileProject(testInfo), 'Mobile-only capture');
    test.setTimeout(120_000);
    const api = new MockApiServer({ nowMs: FIXED_NOW });
    await api.install(context);

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const openEvent = await createRecurringEvent(page, 'Mobile voter flow');
    await page.goto(`/e/${openEvent.slug}`);
    await waitForParticipantSurface(page, 'Mobile voter flow');
    await shot(page, testInfo, '06-participant-mobile-simple.png');

    const advancedButton = page.getByRole('button', { name: 'Advanced' }).first();
    if (await advancedButton.isVisible().catch(() => false)) {
      await advancedButton.click();
      await page.waitForTimeout(500);
    }
    await shot(page, testInfo, '07-participant-mobile-advanced.png');
  });
});
