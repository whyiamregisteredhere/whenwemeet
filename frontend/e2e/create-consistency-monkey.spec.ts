import type { Browser, BrowserContext, BrowserContextOptions, Page, Request } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

type CreateEventPayload = {
  title?: string;
  event_type?: 'one_time' | 'recurring';
  proposed_slots?: Array<{ date?: string; weekday?: number; time?: string }>;
  one_time_dates?: string[];
  recurring_weekdays?: number[];
  access_passcode?: string;
  anonymous_mode?: boolean;
};

const BROKEN_TEXT_PATTERNS = [
  /Something went wrong/i,
  /Worker threw exception/i,
  /undefined is not an object/i,
  /Failed to fetch/i,
  /NaN:NaN/
];

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

async function createSession(
  browser: Browser,
  api: MockApiServer,
  options: BrowserContextOptions
): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId: 'UTC',
    ...options
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('when2plan_locale', 'en');
    } catch {
      // ignore localStorage setup errors in tests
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

async function expectNoBrokenSurface(page: Page, label: string): Promise<void> {
  const text = await page.evaluate(() => document.body?.innerText || '');
  for (const pattern of BROKEN_TEXT_PATTERNS) {
    expect(text, `${label}: matched broken text ${pattern}`).not.toMatch(pattern);
  }
}

async function maybeClickVisible(locator: ReturnType<Page['getByRole']> | ReturnType<Page['locator']>): Promise<boolean> {
  if (!(await locator.count().catch(() => 0))) {
    return false;
  }
  const first = locator.first();
  if (!(await first.isVisible().catch(() => false))) {
    return false;
  }
  await first.click({ timeout: 600 }).catch(() => undefined);
  return true;
}

async function randomCreateInteraction(page: Page, seed: number, steps: number): Promise<void> {
  const random = seededRandom(seed);
  for (let i = 0; i < steps; i += 1) {
    const createForm = page.getByTestId('create-event-form');
    if (!(await createForm.isVisible().catch(() => false))) {
      const createdHeading = page.getByRole('heading', { name: 'Event ready' });
      if (await createdHeading.count().catch(() => 0)) {
        if (await createdHeading.first().isVisible().catch(() => false)) {
          return;
        }
      }
    }
    const action = random();
    if (action < 0.14) {
      const title = page.getByLabel('Title (optional)');
      if (await title.isVisible().catch(() => false)) {
        await title.fill(`monkey-${seed}-${i}`, { timeout: 600 }).catch(() => undefined);
      }
      continue;
    }
    if (action < 0.24) {
      await maybeClickVisible(page.getByRole('button', { name: 'Advanced settings' }));
      continue;
    }
    if (action < 0.32) {
      await maybeClickVisible(page.getByTestId('event-type-recurring-btn'));
      continue;
    }
    if (action < 0.40) {
      await maybeClickVisible(page.getByTestId('event-type-one-time-btn'));
      continue;
    }
    if (action < 0.50) {
      const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      const weekday = weekdays[Math.floor(random() * weekdays.length)];
      await maybeClickVisible(page.getByRole('button', { name: weekday }));
      continue;
    }
    if (action < 0.62) {
      const slotButtons = page.locator('button[title^="Start slot"]');
      const count = await slotButtons.count();
      if (count > 0) {
        const idx = Math.floor(random() * count);
        const target = slotButtons.nth(idx);
        if (await target.isVisible().catch(() => false)) {
          await target.click().catch(() => undefined);
        }
      } else {
        await maybeClickVisible(page.getByRole('button', { name: 'Pick specific times instead' }));
      }
      continue;
    }
    if (action < 0.72) {
      const customUrl = page.getByLabel('Custom event URL');
      if (await customUrl.isVisible().catch(() => false)) {
        const values = ['bad slug !', `team-sync-${i}`, '', 'x'];
        await customUrl.fill(values[Math.floor(random() * values.length)], { timeout: 600 }).catch(() => undefined);
      }
      continue;
    }
    if (action < 0.80) {
      const passcode = page.getByLabel('Voting passcode');
      if (await passcode.isVisible().catch(() => false)) {
        const values = ['short', 'verysecurepass', '', '1234567'];
        await passcode.fill(values[Math.floor(random() * values.length)], { timeout: 600 }).catch(() => undefined);
      }
      continue;
    }
    if (action < 0.88) {
      const checkboxes = page.locator('input[type="checkbox"]');
      const count = await checkboxes.count();
      if (count > 0) {
        const idx = Math.floor(random() * count);
        const target = checkboxes.nth(idx);
        if (await target.isVisible().catch(() => false)) {
          await target.check({ timeout: 600 }).catch(async () => {
            await target.uncheck({ timeout: 600 }).catch(() => undefined);
          });
        }
      }
      continue;
    }
    if (action < 0.94) {
      await maybeClickVisible(page.getByRole('button', { name: 'Create event' }));
      continue;
    }
    await page.waitForTimeout(120);
  }
}

async function finalizeOneTimeSpecificCreate(page: Page, title: string): Promise<{ request: CreateEventPayload; slug: string }> {
  const createForm = page.getByTestId('create-event-form');
  if (!(await createForm.isVisible().catch(() => false))) {
    await page.goto('/');
    await expect(createForm).toBeVisible();
  }
  await page.getByTestId('event-type-one-time-btn').click();
  await page.getByLabel('Title (optional)').fill(title);

  const advancedSettingsToggle = page.getByRole('button', { name: 'Advanced settings' });
  if (await advancedSettingsToggle.count()) {
    if (await advancedSettingsToggle.first().isVisible().catch(() => false)) {
      await advancedSettingsToggle.first().click().catch(() => undefined);
    }
  }

  const customUrl = page.getByLabel('Custom event URL');
  if (await customUrl.isVisible().catch(() => false)) {
    await customUrl.fill('');
  }
  const passcode = page.getByLabel('Voting passcode');
  if (await passcode.isVisible().catch(() => false)) {
    await passcode.fill('');
  }
  const anonymousVoting = page.getByLabel('Allow anonymous voting (name not required)');
  if (await anonymousVoting.isVisible().catch(() => false)) {
    if (await anonymousVoting.isChecked().catch(() => false)) {
      await anonymousVoting.uncheck();
    }
  }

  const specificTimes = page.getByRole('button', { name: 'Pick specific times instead' });
  if (await specificTimes.count()) {
    if (await specificTimes.first().isVisible().catch(() => false)) {
      await specificTimes.first().click();
    }
  }

  const slotButtons = page.locator('button[title^="Start slot"]');
  await expect(slotButtons.first()).toBeVisible();
  for (let i = 0; i < 3; i += 1) {
    await slotButtons.nth(i).click();
  }

  const createRequestPromise = page.waitForRequest(
    (request) => request.method() === 'POST' && new URL(request.url()).pathname === '/api/events'
  );
  const createResponsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
  );
  await page.getByRole('button', { name: 'Create event' }).click();

  const createRequest = await createRequestPromise;
  const createResponse = await createResponsePromise;
  expect(createResponse.status()).toBe(201);
  const responsePayload = (await createResponse.json()) as { slug: string };
  return {
    request: (createRequest.postDataJSON?.() as CreateEventPayload) ?? {},
    slug: responsePayload.slug
  };
}

async function verifyCreatedEvent(page: Page, slug: string, expectedTitle: string): Promise<void> {
  await page.goto(`/e/${slug}`);
  await expect(page.getByRole('heading', { name: expectedTitle })).toBeVisible();
  await expectNoBrokenSurface(page, 'created-event');
  const eventPayload = await page.evaluate(async (eventSlug) => {
    const response = await fetch(`/api/events/${eventSlug}`);
    if (!response.ok) {
      throw new Error(`failed to load created event ${response.status}`);
    }
    return response.json();
  }, slug);
  expect(eventPayload.event.title).toBe(expectedTitle);
  expect(eventPayload.event.event_type).toBe('one_time');
  expect(Array.isArray(eventPayload.event_slots)).toBe(true);
  expect(eventPayload.event_slots.length).toBe(3);
}

test.describe('Create consistency monkey', () => {
  test('desktop create flow survives chaotic interaction and still creates the intended event', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC'
    });
    const pageErrors: string[] = [];
    const requestFailures: string[] = [];

    session.page.on('pageerror', (error) => pageErrors.push(error.message));
    session.page.on('requestfailed', (request) => {
      const url = request.url();
      if (url.includes('/api/') || url.includes('/e/') || url.includes('/s/')) {
        requestFailures.push(`${request.method()} ${url}`);
      }
    });

    try {
      await session.page.goto('/');
      await randomCreateInteraction(session.page, 20260531, 70);
      await expectNoBrokenSurface(session.page, 'desktop-create-chaos');

      const finalTitle = 'Create monkey desktop final';
      const { request, slug } = await finalizeOneTimeSpecificCreate(session.page, finalTitle);
      expect(request.title).toBe(finalTitle);
      expect(request.event_type).toBe('one_time');
      expect(Array.isArray(request.proposed_slots)).toBe(true);
      expect(request.proposed_slots).toHaveLength(3);
      expect(request.access_passcode || '').toBe('');
      await verifyCreatedEvent(session.page, slug, finalTitle);
      expect(pageErrors).toEqual([]);
      expect(requestFailures).toEqual([]);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('mobile create flow survives chaotic interaction and still creates the intended event', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });
    const pageErrors: string[] = [];
    const requestFailures: string[] = [];

    session.page.on('pageerror', (error) => pageErrors.push(error.message));
    session.page.on('requestfailed', (request) => {
      const url = request.url();
      if (url.includes('/api/') || url.includes('/e/') || url.includes('/s/')) {
        requestFailures.push(`${request.method()} ${url}`);
      }
    });

    try {
      await session.page.goto('/');
      await randomCreateInteraction(session.page, 20260601, 64);
      await expectNoBrokenSurface(session.page, 'mobile-create-chaos');

      const finalTitle = 'Create monkey mobile final';
      const { request, slug } = await finalizeOneTimeSpecificCreate(session.page, finalTitle);
      expect(request.title).toBe(finalTitle);
      expect(request.event_type).toBe('one_time');
      expect(Array.isArray(request.proposed_slots)).toBe(true);
      expect(request.proposed_slots).toHaveLength(3);
      await verifyCreatedEvent(session.page, slug, finalTitle);
      expect(pageErrors).toEqual([]);
      expect(requestFailures).toEqual([]);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
