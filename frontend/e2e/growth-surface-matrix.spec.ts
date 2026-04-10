import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type { APIRequestContext, BrowserContext, Page, TestInfo } from '@playwright/test';
import { expect, test } from '@playwright/test';

const FIXED_NOW = Date.UTC(2026, 0, 15, 12, 0, 0);
const FRONTEND_BASE = process.env.PLAYWRIGHT_FRONTEND_BASE_URL || 'http://127.0.0.1:4173';
const BACKEND_BASE = process.env.PLAYWRIGHT_BACKEND_BASE_URL || 'http://127.0.0.1:8080';
const OUT_DIR = process.env.UIUX_OUT_DIR
  ? resolve(process.cwd(), process.env.UIUX_OUT_DIR)
  : resolve(process.cwd(), 'uiux-catalog', '2026-03-11-growth-surface-matrix');

type CreatedEvent = {
  slug: string;
  organizerToken: string;
};

type ParticipantCreds = {
  participantId: string;
  editToken: string;
};

type EventViewPayload = {
  event_slots: Array<{ slot_start_utc: string }>;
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
  await page.goto(FRONTEND_BASE, { waitUntil: 'domcontentloaded' });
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
    page.getByText('Your vote saved').first(),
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
      window.localStorage.setItem('when2plan_locale', 'en');
      window.localStorage.setItem('when2plan_theme', 'light');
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

async function apiJson<T>(responsePromise: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const response = await responsePromise;
  const text = await response.text();
  if (!response.ok()) {
    throw new Error(`API ${response.url()} failed: ${response.status()} ${text}`);
  }
  return JSON.parse(text) as T;
}

async function createRecurringEvent(request: APIRequestContext, title: string): Promise<CreatedEvent> {
  const created = await apiJson<{ slug: string; organizer_token: string }>(
    request.post(`${BACKEND_BASE}/api/events`, {
      data: {
        title,
        event_type: 'recurring',
        event_timezone: 'America/Toronto',
        slot_duration_minutes: 30,
        proposed_slots: [
          { weekday: 1, time: '08:30' },
          { weekday: 1, time: '09:00' },
          { weekday: 3, time: '08:30' },
          { weekday: 5, time: '09:00' }
        ]
      }
    })
  );
  return {
    slug: created.slug,
    organizerToken: created.organizer_token
  };
}

async function getEventView(request: APIRequestContext, slug: string, organizerToken?: string): Promise<EventViewPayload> {
  const headers: Record<string, string> = {};
  if (organizerToken) {
    headers['X-Organizer-Token'] = organizerToken;
  }
  return apiJson<EventViewPayload>(
    request.get(`${BACKEND_BASE}/api/events/${slug}`, {
      headers
    })
  );
}

async function createParticipant(request: APIRequestContext, slug: string, name: string, timezone = 'America/Toronto'): Promise<ParticipantCreds> {
  const created = await apiJson<{ participant: { id: string }; edit_token: string }>(
    request.post(`${BACKEND_BASE}/api/events/${slug}/participants`, {
      data: {
        name,
        timezone
      }
    })
  );
  return {
    participantId: created.participant.id,
    editToken: created.edit_token
  };
}

async function voteSlots(
  request: APIRequestContext,
  slug: string,
  participant: ParticipantCreds,
  slotStartsUTC: string[],
  timezone = 'America/Toronto'
): Promise<void> {
  await apiJson(
    request.put(`${BACKEND_BASE}/api/events/${slug}/participants/${participant.participantId}/availability`, {
      data: {
        edit_token: participant.editToken,
        timezone,
        slot_start_utc: slotStartsUTC
      }
    })
  );
}

async function finalizeEvent(request: APIRequestContext, slug: string, organizerToken: string, slotStartsUTC: string[]): Promise<void> {
  await apiJson(
    request.post(`${BACKEND_BASE}/api/events/${slug}/lock`, {
      headers: {
        'X-Idempotency-Key': `matrix:${slug}:${slotStartsUTC.join(',') || 'none'}`
      },
      data: {
        organizer_token: organizerToken,
        slot_start_utc_list: slotStartsUTC
      }
    })
  );
}

async function saveOrganizerToken(page: Page, slug: string, organizerToken: string): Promise<void> {
  await page.goto(`${FRONTEND_BASE}/`);
  await page.evaluate(({ eventSlug, token }) => {
    const key = `commontime:org:${eventSlug}`;
    window.localStorage.setItem(key, token);
    const cookieKey = `ct_${encodeURIComponent(key)}`;
    document.cookie = `${cookieKey}=${encodeURIComponent(token)}; Max-Age=${3650 * 24 * 60 * 60}; Path=/; SameSite=Lax`;
  }, { eventSlug: slug, token: organizerToken });
}

function isMobileProject(testInfo: TestInfo): boolean {
  return /mobile|iphone|pixel|safari/i.test(testInfo.project.name);
}

test.describe('growth surface screenshot matrix', () => {
  test.beforeEach(async ({ context }) => {
    await seedPageContext(context);
  });

  test('captures promo, share, and final-answer surfaces', async ({ page, request }, testInfo) => {
    test.setTimeout(180_000);

    const openEvent = await createRecurringEvent(request, 'Global team sync');
    const lockedEvent = await createRecurringEvent(request, 'Final answer demo');

    const lockedView = await getEventView(request, lockedEvent.slug, lockedEvent.organizerToken);
    const lockedParticipant = await createParticipant(request, lockedEvent.slug, 'Alex');
    await voteSlots(request, lockedEvent.slug, lockedParticipant, lockedView.event_slots.slice(0, 2).map((slot) => slot.slot_start_utc));
    await finalizeEvent(request, lockedEvent.slug, lockedEvent.organizerToken, [lockedView.event_slots[0].slot_start_utc]);

    await page.goto(`${FRONTEND_BASE}/about`);
    await expect(page.getByText('Find the best time fast. Share one link. Finish cleanly.')).toBeVisible();
    await shot(page, testInfo, '01-promo-homepage.png');

    const openShareResponse = await request.get(`${BACKEND_BASE}/s/${openEvent.slug}`);
    let openShareHtml = await openShareResponse.text();
    expect(openShareResponse.ok()).toBeTruthy();
    openShareHtml = openShareHtml
      .replace(/<meta http-equiv="refresh"[\s\S]*?>/gi, '')
      .replace(/<script>[\s\S]*?window\.location\.replace[\s\S]*?<\/script>/gi, '');
    await page.setContent(openShareHtml, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('link', { name: 'Continue to event' })).toBeVisible();
    await shot(page, testInfo, '02-share-open-page.png');

    const lockedShareResponse = await request.get(`${BACKEND_BASE}/s/${lockedEvent.slug}`);
    let lockedShareHtml = await lockedShareResponse.text();
    expect(lockedShareResponse.ok()).toBeTruthy();
    lockedShareHtml = lockedShareHtml
      .replace(/<meta http-equiv="refresh"[\s\S]*?>/gi, '')
      .replace(/<script>[\s\S]*?window\.location\.replace[\s\S]*?<\/script>/gi, '');
    await page.setContent(lockedShareHtml, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('link', { name: 'Continue to final answer' })).toBeVisible();
    await shot(page, testInfo, '03-share-locked-final-answer-page.png');

    await saveOrganizerToken(page, lockedEvent.slug, lockedEvent.organizerToken);
    await page.goto(`${FRONTEND_BASE}/e/${lockedEvent.slug}`);
    await waitForLockedOrganizerSurface(page, 'Final answer demo');
    await shot(page, testInfo, '04-organizer-locked-final-answer.png');

    await clearClientState(page);
    await page.goto(`${FRONTEND_BASE}/e/${lockedEvent.slug}`);
    await expect(page.getByTestId('final-answer-card')).toBeVisible();
    await shot(page, testInfo, '05-participant-locked-final-answer.png');
  });

  test('captures participant mobile simple and advanced states', async ({ page, request }, testInfo) => {
    test.skip(!isMobileProject(testInfo), 'Mobile-only capture');
    test.setTimeout(120_000);

    const openEvent = await createRecurringEvent(request, 'Mobile voter flow');
    await page.goto(`${FRONTEND_BASE}/e/${openEvent.slug}`);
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
