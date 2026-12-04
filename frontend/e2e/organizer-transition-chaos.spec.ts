import type { Browser, BrowserContext, BrowserContextOptions, Page, Request } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
  errors: string[];
  requestFailures: string[];
};

type CreatedEvent = {
  slug: string;
  organizerToken: string;
  eventUrl: string;
};

const BAD_TEXT_PATTERNS = [
  /Something went wrong/i,
  /An unexpected error occurred/i,
  /Worker threw exception/i,
  /Cloudflare Ray ID/i,
  /undefined is not an object/i,
  /Failed to fetch/i,
  /Load failed/i,
  /availability must be an array/i,
  /NaN:NaN/
];

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

async function createSession(browser: Browser, api: MockApiServer, options: BrowserContextOptions = {}): Promise<Session> {
  const context = await browser.newContext({ locale: 'en-US', timezoneId: 'UTC', ...options });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('whenwemeet_locale', 'en');
    } catch {
      // ignore
    }
    Object.defineProperty(window, 'EventSource', { configurable: true, value: undefined });
  });
  await api.install(context);
  const page = await context.newPage();
  const errors: string[] = [];
  const requestFailures: string[] = [];
  page.on('pageerror', (error) => errors.push(error.stack || error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      const text = message.text();
      if (/^Failed to load resource: the server responded with a status of (400|404)\b/.test(text)) return;
      errors.push(text);
    }
  });
  page.on('requestfailed', (request: Request) => {
    const failureText = request.failure()?.errorText?.toLowerCase() || '';
    if ((request.url().includes('/api/') || request.url().includes('/e/') || request.url().includes('/s/')) && !failureText.includes('aborted') && !failureText.includes('cancel')) {
      requestFailures.push(`${request.method()} ${request.url()}`);
    }
  });
  return { context, page, errors, requestFailures };
}

async function createEventFromUi(page: Page, title: string): Promise<CreatedEvent> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  const slotButtons = page.locator('button[title^="Start slot"]');
  await expect(slotButtons.first()).toBeVisible();
  const count = Math.min(await slotButtons.count(), 6);
  for (let i = 0; i < count; i += 1) {
    await slotButtons.nth(i).click();
  }
  const createResponsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
  );
  await page.getByRole('button', { name: 'Create event' }).click();
  const createResponse = await createResponsePromise;
  expect(createResponse.status()).toBe(201);
  const payload = (await createResponse.json()) as { slug: string; organizer_token: string };
  await page.evaluate(({ slug, token }) => {
    try {
      window.localStorage.setItem(`whenwemeet:org:${slug}`, token);
      window.localStorage.setItem(`whenwemeet:org:hint:${slug}`, '1');
    } catch {
      // ignore
    }
  }, { slug: payload.slug, token: payload.organizer_token });
  return {
    slug: payload.slug,
    organizerToken: payload.organizer_token,
    eventUrl: await page.evaluate((slug) => `${window.location.origin}/e/${slug}`, payload.slug),
  };
}

async function expectNoBrokenSurface(page: Page, label: string, session: Session): Promise<void> {
  await expect(page.locator('main')).toBeVisible();
  const bodyText = await page.evaluate(() => document.body?.innerText || '');
  for (const pattern of BAD_TEXT_PATTERNS) {
    expect(bodyText, `${label}: matched broken text ${pattern}`).not.toMatch(pattern);
  }
  expect(session.errors, `${label}: page/console errors`).toEqual([]);
  expect(session.requestFailures, `${label}: request failures`).toEqual([]);
}

async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    root: document.documentElement.scrollWidth,
    body: document.body?.scrollWidth ?? 0,
    inner: window.innerWidth,
  }));
  expect(Math.max(metrics.root, metrics.body), `${label}: horizontal overflow`).toBeLessThanOrEqual(metrics.inner + 2);
}

async function ensureParticipantReady(page: Page, eventUrl: string, name: string): Promise<void> {
  if (!page.url().includes('/e/')) {
    await page.goto(eventUrl);
  }
  const nameField = page.locator('input[placeholder="Your name"], [data-testid="participant-identity-panel"] input[type="text"]').first();
  if ((await nameField.count().catch(() => 0)) > 0 && (await nameField.isVisible().catch(() => false))) {
    await nameField.fill(name);
  }
}

async function findVoteButtons(page: Page) {
  const buttons = page.getByTestId('availability-grid-surface').locator('button');
  const count = await buttons.count();
  const matches = [] as typeof buttons[];
  for (let i = 0; i < count; i += 1) {
    const button = buttons.nth(i);
    if (!(await button.isVisible().catch(() => false))) continue;
    const row = await button.getAttribute('data-row').catch(() => null);
    const col = await button.getAttribute('data-col').catch(() => null);
    if (row !== null && col !== null) {
      matches.push(button);
    }
  }
  return matches;
}

async function participantVoteChaos(page: Page, eventUrl: string, name: string, random: () => number, locked: boolean): Promise<void> {
  await ensureParticipantReady(page, eventUrl, name);
  if (random() < 0.2) {
    const timezoneButton = page.getByRole('button', { name: /Change timezone|Hide options/ }).first();
    if (await timezoneButton.isVisible().catch(() => false)) {
      await timezoneButton.click().catch(() => undefined);
      const search = page.getByLabel('Search timezone').first();
      if (await search.isVisible().catch(() => false)) {
        const query = ['toronto', 'berlin', 'tokyo', 'utc'][Math.floor(random() * 4)];
        await search.fill(query).catch(() => undefined);
        const option = page.locator('.timezone-picker-panel button').first();
        if (await option.isVisible().catch(() => false)) {
          await option.click().catch(() => undefined);
        }
      }
      return;
    }
  }
  const voteButtons = await findVoteButtons(page);
  if (voteButtons.length === 0) return;
  const button = voteButtons[Math.floor(random() * voteButtons.length)];
  const taps = locked ? 1 : 1 + Math.floor(random() * 3);
  for (let i = 0; i < taps; i += 1) {
    // Short timeout: a locked (aria-disabled) slot would otherwise make click() wait forever.
    await button.click({ timeout: 2000 }).catch(() => undefined);
    if (random() < 0.5) {
      await page.waitForTimeout(20 + Math.floor(random() * 70));
    }
  }
}

async function organizerOpenFinalize(page: Page, eventUrl: string): Promise<void> {
  await page.goto(eventUrl);
  await page.waitForFunction(() => !document.body?.innerText?.includes('Preparing your scheduling space.'), undefined, { timeout: 10000 });
  await expect(page.locator('main')).toBeVisible();
  const closeButton = page.getByRole('button', { name: 'Close voting' }).first();
  const finalizeControl = page.getByRole('button', { name: /Close voting and lock selected times|Close voting without final time/ }).first();
  // The organizer panel mounts after the event loads; wait for either entry point.
  await expect(closeButton.or(finalizeControl).first()).toBeVisible({ timeout: 10000 }).catch(() => undefined);
  if (await closeButton.isVisible().catch(() => false)) {
    await closeButton.click();
    await expect(page.getByRole('button', { name: /Close voting and lock selected times|Close voting without final time/ }).first()).toBeVisible();
    return;
  }
  const finalizePrimary = page.getByRole('button', { name: /Close voting and lock selected times|Close voting without final time/ }).first();
  if (await finalizePrimary.isVisible().catch(() => false)) {
    return;
  }
  throw new Error('Organizer could not open finalize controls');
}

async function organizerFinalizeViaUi(page: Page, eventUrl: string, random: () => number): Promise<string[]> {
  await organizerOpenFinalize(page, eventUrl);
  const checkboxes = page.locator('input[type="checkbox"]');
  const count = await checkboxes.count();
  expect(count, 'finalize checkbox count').toBeGreaterThan(0);
  const selectedIndexes = new Set<number>();
  const picks = 1 + Math.floor(random() * Math.min(2, count));
  while (selectedIndexes.size < picks) {
    selectedIndexes.add(Math.floor(random() * count));
  }
  for (const index of selectedIndexes) {
    await checkboxes.nth(index).check();
  }
  const selectedLabels = await Promise.all(
    [...selectedIndexes].map(async (index) => (await checkboxes.nth(index).locator('..').textContent()) || '')
  );
  await page.getByRole('button', { name: /Close voting and lock selected times|Close voting without final time/ }).first().click();
  await expect(page.getByTestId('final-answer-card')).toBeVisible({ timeout: 10000 });
  return selectedLabels;
}

async function organizerEditFinalTimeViaUi(page: Page, random: () => number): Promise<void> {
  const editButton = page.getByRole('button', { name: 'Edit final time' }).first();
  await expect(editButton).toBeVisible();
  await editButton.click();
  const updateButton = page.getByRole('button', { name: /Update locked time|Clear locked time/ }).first();
  await expect(updateButton).toBeVisible();
  const checkboxes = page.locator('input[type="checkbox"]');
  const count = await checkboxes.count();
  expect(count, 'update checkbox count').toBeGreaterThan(0);
  for (let i = 0; i < count; i += 1) {
    await checkboxes.nth(i).setChecked(false).catch(() => undefined);
  }
  const picks = 1 + Math.floor(random() * Math.min(2, count));
  const selectedIndexes = new Set<number>();
  while (selectedIndexes.size < picks) {
    selectedIndexes.add(Math.floor(random() * count));
  }
  for (const index of selectedIndexes) {
    await checkboxes.nth(index).check();
  }
  await updateButton.click();
  await expect(page.getByTestId('final-answer-card')).toBeVisible({ timeout: 10000 });
}

function normalizeVotes(value: ReturnType<MockApiServer['getParticipantVotesByName']>) {
  return {
    available: [...(value?.available || [])].sort((a, b) => a.localeCompare(b)),
    ifNeeded: [...(value?.ifNeeded || [])].sort((a, b) => a.localeCompare(b)),
    cannotMake: [...(value?.cannotMake || [])].sort((a, b) => a.localeCompare(b)),
  };
}

async function runOrganizerChaos(browser: Browser, seed: number): Promise<void> {
  const api = new MockApiServer();
  const random = seededRandom(seed);
  const organizer = await createSession(browser, api, {});
  const created = await createEventFromUi(organizer.page, `Organizer chaos ${seed}`);
  await organizer.page.goto(created.eventUrl);

  const participants = [
    { name: 'P1', session: await createSession(browser, api, { timezoneId: 'America/Toronto' }), mobile: false },
    { name: 'P2', session: await createSession(browser, api, { timezoneId: 'Europe/Berlin', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), mobile: true },
    { name: 'P3', session: await createSession(browser, api, { timezoneId: 'Asia/Tokyo' }), mobile: false },
  ];

  try {
    for (const participant of participants) {
      await participant.session.page.goto(created.eventUrl);
      await ensureParticipantReady(participant.session.page, created.eventUrl, participant.name);
    }

    for (let round = 0; round < 18; round += 1) {
      const actor = participants[Math.floor(random() * participants.length)];
      await participantVoteChaos(actor.session.page, created.eventUrl, actor.name, random, false);
      if (round % 4 === 3) {
        await expectNoBrokenSurface(organizer.page, `organizer-open-${seed}-${round}`, organizer);
        for (const participant of participants) {
          await expectNoBrokenSurface(participant.session.page, `participant-open-${seed}-${round}-${participant.name}`, participant.session);
          if (participant.mobile) {
            await expectNoHorizontalOverflow(participant.session.page, `participant-open-${seed}-${round}-${participant.name}`);
          }
        }
      }
    }

    await organizerFinalizeViaUi(organizer.page, created.eventUrl, random);
    const lockedSnapshots = new Map<string, ReturnType<typeof normalizeVotes>>();
    for (const participant of participants) {
      await participant.session.page.reload();
      await expect(participant.session.page.getByTestId('final-answer-card')).toBeVisible();
      lockedSnapshots.set(participant.name, normalizeVotes(api.getParticipantVotesByName(created.slug, participant.name)));
    }

    for (let round = 0; round < 9; round += 1) {
      const actor = participants[Math.floor(random() * participants.length)];
      await participantVoteChaos(actor.session.page, created.eventUrl, actor.name, random, true);
      if (round % 3 === 2) {
        for (const participant of participants) {
          expect(normalizeVotes(api.getParticipantVotesByName(created.slug, participant.name)), `locked votes stable for ${participant.name}`).toEqual(lockedSnapshots.get(participant.name));
        }
      }
    }

    await organizerEditFinalTimeViaUi(organizer.page, random);
    for (const participant of participants) {
      await participant.session.page.reload();
      await expect(participant.session.page.getByTestId('final-answer-card')).toBeVisible();
      await expectNoBrokenSurface(participant.session.page, `participant-final-${seed}-${participant.name}`, participant.session);
      if (participant.mobile) {
        await expectNoHorizontalOverflow(participant.session.page, `participant-final-${seed}-${participant.name}`);
      }
    }
    await expectNoBrokenSurface(organizer.page, `organizer-final-${seed}`, organizer);
  } finally {
    await Promise.all([organizer.context.close(), ...participants.map((participant) => participant.session.context.close())].map((promise) => promise.catch(() => undefined)));
  }
}

test.describe('Organizer transition chaos', () => {
  test.describe.configure({ timeout: 120000 });

  for (const seed of [2026053101, 2026053102, 2026053103]) {
    test(`organizer finalize/edit transitions remain valid under participant churn (seed ${seed})`, async ({ browser }) => {
      await runOrganizerChaos(browser, seed);
    });
  }
});
