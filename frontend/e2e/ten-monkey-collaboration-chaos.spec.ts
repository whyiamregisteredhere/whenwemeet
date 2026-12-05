import type { Browser, BrowserContext, BrowserContextOptions, Locator, Page, Request } from '@playwright/test';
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
  shareUrl: string;
};

type Monkey = {
  role: 'organizer' | 'participant';
  name: string;
  session: Session;
  mobile: boolean;
  timezone: string;
};

type VoteSnapshot = {
  available: string[];
  ifNeeded: string[];
  cannotMake: string[];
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

const MONKEY_TIMEZONES = [
  'UTC',
  'America/Toronto',
  'America/Los_Angeles',
  'Europe/Berlin',
  'Europe/London',
  'Asia/Tokyo',
  'Asia/Kolkata',
  'Australia/Sydney',
  'America/Sao_Paulo',
  'Pacific/Auckland'
] as const;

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
  options: BrowserContextOptions = {}
): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId: 'UTC',
    ...options,
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('whenwemeet_locale', 'en');
    } catch {
      // ignore
    }
    Object.defineProperty(window, 'EventSource', {
      configurable: true,
      value: undefined,
    });
  });
  await api.install(context);
  const page = await context.newPage();
  const errors: string[] = [];
  const requestFailures: string[] = [];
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
  page.on('requestfailed', (request: Request) => {
    const url = request.url();
    const failureText = request.failure()?.errorText?.toLowerCase() || '';
    if ((url.includes('/api/') || url.includes('/e/') || url.includes('/s/')) && !failureText.includes('aborted') && !failureText.includes('cancel')) {
      requestFailures.push(`${request.method()} ${url}`);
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
  const payload = (await createResponse.json()) as {
    slug: string;
    organizer_token: string;
  };
  await page.evaluate(({ slug, token }) => {
    try {
      window.localStorage.setItem(`whenwemeet:org:${slug}`, token);
      window.localStorage.setItem(`whenwemeet:org:hint:${slug}`, '1');
    } catch {
      // ignore storage failures in tests
    }
  }, { slug: payload.slug, token: payload.organizer_token });
  return {
    slug: payload.slug,
    organizerToken: payload.organizer_token,
    eventUrl: await page.evaluate((slug) => `${window.location.origin}/e/${slug}`, payload.slug),
    shareUrl: await page.evaluate((slug) => `${window.location.origin}/s/${slug}`, payload.slug),
  };
}

async function visible(locator: Locator): Promise<boolean> {
  return (await locator.count().catch(() => 0)) > 0 && (await locator.first().isVisible().catch(() => false));
}

async function expectNoBrokenSurface(page: Page, label: string, session: Session): Promise<void> {
  await expect(page.locator('main')).toBeVisible();
  const bodyText = await page.evaluate(() => document.body?.innerText || '');
  for (const pattern of BAD_TEXT_PATTERNS) {
    expect(bodyText, `${label}: matched broken text pattern ${pattern}`).not.toMatch(pattern);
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
  expect(Math.max(metrics.root, metrics.body), `${label}: horizontal overflow root=${metrics.root} body=${metrics.body} inner=${metrics.inner}`).toBeLessThanOrEqual(metrics.inner + 2);
}

async function findVoteButtons(page: Page): Promise<Locator[]> {
  const buttons = page.getByTestId('availability-grid-surface').locator('button');
  const count = await buttons.count();
  const matches: Locator[] = [];
  for (let i = 0; i < count; i += 1) {
    const button = buttons.nth(i);
    if (!(await button.isVisible().catch(() => false))) continue;
    const row = await button.getAttribute('data-row').catch(() => null);
    const col = await button.getAttribute('data-col').catch(() => null);
    if (row !== null && col !== null) {
      matches.push(button);
      continue;
    }
    const label = `${(await button.getAttribute('aria-label').catch(() => null)) || ''} ${(await button.textContent().catch(() => null)) || ''}`.trim();
    if (/\d{1,2}:\d{2}-\d{1,2}:\d{2}/.test(label)) {
      matches.push(button);
    }
  }
  return matches;
}

async function ensureParticipantReady(monkey: Monkey, eventUrl: string): Promise<void> {
  const { page } = monkey.session;
  if (!page.url().includes('/e/')) {
    await page.goto(eventUrl);
  }
  await page.goto(eventUrl);
  await expect(page.locator('main')).toBeVisible();
  const nameField = page.locator('input[placeholder="Your name"], [data-testid="participant-identity-panel"] input[type="text"]').first();
  if (await visible(nameField)) {
    await nameField.fill(monkey.name);
  }
}

async function randomTimezoneChange(page: Page, random: () => number): Promise<void> {
  const toggle = page.getByRole('button', { name: /Change timezone|Hide options/ }).first();
  if (!(await visible(toggle))) {
    const moreOptions = page.getByText('More options').first();
    if (await visible(moreOptions)) {
      await moreOptions.click().catch(() => undefined);
    }
  }
  if (await visible(toggle)) {
    await toggle.click().catch(() => undefined);
  }
  const search = page.getByLabel('Search timezone').first();
  if (!(await visible(search))) {
    return;
  }
  const queries = ['toronto', 'berlin', 'tokyo', 'utc', 'sydney'];
  const query = queries[Math.floor(random() * queries.length)];
  await search.fill(query).catch(() => undefined);
  const option = page.locator('.timezone-picker-panel button').first();
  if (await visible(option)) {
    await option.click().catch(() => undefined);
  }
}

async function participantAction(monkey: Monkey, eventUrl: string, random: () => number, locked: boolean): Promise<void> {
  const { page } = monkey.session;
  await ensureParticipantReady(monkey, eventUrl);
  const action = Math.floor(random() * (locked ? 4 : 6));
  if (action === 0) {
    const voteButtons = await findVoteButtons(page);
    if (voteButtons.length > 0) {
      const button = voteButtons[Math.floor(random() * voteButtons.length)];
      const taps = locked ? 1 : 1 + Math.floor(random() * 3);
      for (let i = 0; i < taps; i += 1) {
        await button.click().catch(() => undefined);
        if (random() < 0.5) {
          await page.waitForTimeout(Math.floor(20 + random() * 70));
        }
      }
    }
    return;
  }
  if (action === 1 && !locked) {
    const clearAll = page.getByRole('button', { name: 'Clear this day' }).first();
    if (await visible(clearAll)) {
      await clearAll.click().catch(() => undefined);
      return;
    }
  }
  if (action === 2 && !locked) {
    const markAll = page.getByRole('button', { name: 'Can make all day' }).first();
    if (await visible(markAll)) {
      await markAll.click().catch(() => undefined);
      return;
    }
  }
  if (action === 3) {
    await randomTimezoneChange(page, random);
    return;
  }
  if (action === 4) {
    await page.reload().catch(() => undefined);
    return;
  }
  await page.waitForTimeout(Math.floor(40 + random() * 120));
}

async function organizerMaybePrepareFinalize(page: Page, random: () => number): Promise<void> {
  const toggle = page.getByRole('button', { name: /Close voting|Cancel close|Edit final time|Cancel edit/ }).first();
  if (!(await visible(toggle))) {
    return;
  }
  await toggle.click().catch(() => undefined);
  const checkboxes = page.locator('input[type="checkbox"]');
  const count = await checkboxes.count();
  if (count === 0) return;
  const picks = 1 + Math.floor(random() * Math.min(2, count));
  for (let i = 0; i < picks; i += 1) {
    const index = Math.floor(random() * count);
    await checkboxes.nth(index).check().catch(() => undefined);
  }
}

async function organizerFinalize(
  page: Page,
  slug: string,
  organizerToken: string,
  previousLockedSlots: string[] | null,
  random: () => number
): Promise<string[]> {
  const nextLockedSlots = await page.evaluate(async ({ eventSlug, token, previous }) => {
    const viewResponse = await fetch(`/api/events/${eventSlug}`, {
      headers: { 'X-Organizer-Token': token },
    });
    if (!viewResponse.ok) {
      throw new Error(`Failed to load organizer view: ${viewResponse.status}`);
    }
    const view = (await viewResponse.json()) as { slots: Array<{ slot_start_utc: string }> };
    const slotStarts = view.slots.map((slot) => slot.slot_start_utc);
    if (slotStarts.length === 0) {
      throw new Error('No slots available to finalize');
    }
    const desiredCount = Math.min(slotStarts.length, 1 + Math.floor(Math.random() * Math.min(2, slotStarts.length)));
    const selected: string[] = [];
    for (const slotStart of slotStarts) {
      const shouldPreferDifferent = Array.isArray(previous) && previous.length > 0 && !previous.includes(slotStart);
      if (shouldPreferDifferent && selected.length < desiredCount) {
        selected.push(slotStart);
      }
    }
    for (const slotStart of slotStarts) {
      if (selected.length >= desiredCount) break;
      if (!selected.includes(slotStart)) {
        selected.push(slotStart);
      }
    }
    const lockResponse = await fetch(`/api/events/${eventSlug}/lock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Organizer-Token': token },
      body: JSON.stringify({ organizer_token: token, slot_start_utc_list: selected }),
    });
    if (!lockResponse.ok) {
      throw new Error(`Finalize failed: ${lockResponse.status}`);
    }
    const payload = (await lockResponse.json()) as { event?: { locked_slot_start_utc_list?: string[] } };
    return payload.event?.locked_slot_start_utc_list || selected;
  }, { eventSlug: slug, token: organizerToken, previous: previousLockedSlots });
  await page.goto(`/e/${slug}`);
  return nextLockedSlots;
}

function normalizeVoteSnapshot(value: ReturnType<MockApiServer['getParticipantVotesByName']>): VoteSnapshot {
  return {
    available: [...(value?.available || [])].sort((a, b) => a.localeCompare(b)),
    ifNeeded: [...(value?.ifNeeded || [])].sort((a, b) => a.localeCompare(b)),
    cannotMake: [...(value?.cannotMake || [])].sort((a, b) => a.localeCompare(b)),
  };
}

async function assertParticipantInvariant(monkey: Monkey, label: string, locked: boolean): Promise<void> {
  await expectNoBrokenSurface(monkey.session.page, label, monkey.session);
  const syncingVisible = await monkey.session.page.locator('[data-testid="vote-save-status"][data-state="local"]').count();
  const savingVisible = await monkey.session.page.locator('[data-testid="vote-save-status"][data-state="saving"]').count();
  const savedVisible = await monkey.session.page.locator('[data-testid="vote-save-status"][data-state="saved"]').count();
  const visibleCount = Number(syncingVisible > 0) + Number(savingVisible > 0) + Number(savedVisible > 0);
  expect(visibleCount, `${label}: only one sync status visible`).toBeLessThanOrEqual(1);
  if (monkey.mobile) {
    expect(await monkey.session.page.getByTestId('vote-brush-controls').count().catch(() => 0), `${label}: mobile should not show desktop brush controls`).toBe(0);
    expect(await monkey.session.page.getByTestId('compact-vote-brush-controls').count().catch(() => 0), `${label}: mobile should not show compact brush controls`).toBe(0);
    await expectNoHorizontalOverflow(monkey.session.page, label);
  }
  if (locked) {
    await expect(monkey.session.page.getByTestId('final-answer-card')).toBeVisible();
  }
}

async function runTenMonkeyScenario(browser: Browser, seed: number): Promise<void> {
  const api = new MockApiServer();
  const organizerSession = await createSession(browser, api, {});
  const created = await createEventFromUi(organizerSession.page, `Ten monkey chaos ${seed}`);
  await organizerSession.page.goto(`/restore/${created.slug}#token=${encodeURIComponent(created.organizerToken)}`);
  await organizerSession.page.waitForURL(new RegExp(`/e/${created.slug}`));
  await organizerSession.page.goto(created.eventUrl);
  const monkeys: Monkey[] = [
    { role: 'organizer', name: 'Organizer Monkey', session: organizerSession, mobile: false, timezone: MONKEY_TIMEZONES[0] },
    { role: 'participant', name: 'Monkey 1', session: await createSession(browser, api, { timezoneId: MONKEY_TIMEZONES[1] }), mobile: false, timezone: MONKEY_TIMEZONES[1] },
    { role: 'participant', name: 'Monkey 2', session: await createSession(browser, api, { timezoneId: MONKEY_TIMEZONES[2] }), mobile: false, timezone: MONKEY_TIMEZONES[2] },
    { role: 'participant', name: 'Monkey 3', session: await createSession(browser, api, { timezoneId: MONKEY_TIMEZONES[3], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), mobile: true, timezone: MONKEY_TIMEZONES[3] },
    { role: 'participant', name: 'Monkey 4', session: await createSession(browser, api, { timezoneId: MONKEY_TIMEZONES[4], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), mobile: true, timezone: MONKEY_TIMEZONES[4] },
    { role: 'participant', name: 'Monkey 5', session: await createSession(browser, api, { timezoneId: MONKEY_TIMEZONES[5], viewport: { width: 834, height: 1194 }, isMobile: true, hasTouch: true }), mobile: true, timezone: MONKEY_TIMEZONES[5] },
    { role: 'participant', name: 'Monkey 6', session: await createSession(browser, api, { timezoneId: MONKEY_TIMEZONES[6] }), mobile: false, timezone: MONKEY_TIMEZONES[6] },
    { role: 'participant', name: 'Monkey 7', session: await createSession(browser, api, { timezoneId: MONKEY_TIMEZONES[7], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), mobile: true, timezone: MONKEY_TIMEZONES[7] },
    { role: 'participant', name: 'Monkey 8', session: await createSession(browser, api, { timezoneId: MONKEY_TIMEZONES[8] }), mobile: false, timezone: MONKEY_TIMEZONES[8] },
    { role: 'participant', name: 'Monkey 9', session: await createSession(browser, api, { timezoneId: MONKEY_TIMEZONES[9] }), mobile: false, timezone: MONKEY_TIMEZONES[9] },
  ];

  const random = seededRandom(seed);
  try {
    for (const monkey of monkeys.slice(1)) {
      await monkey.session.page.goto(created.eventUrl);
      await ensureParticipantReady(monkey, created.eventUrl);
    }

    for (let round = 0; round < 45; round += 1) {
      const actor = monkeys[Math.floor(random() * monkeys.length)];
      if (actor.role === 'organizer') {
        if (random() < 0.55) {
          await organizerSession.page.reload().catch(() => undefined);
        } else {
          await organizerMaybePrepareFinalize(organizerSession.page, random);
        }
      } else {
        await participantAction(actor, created.eventUrl, random, false);
      }
      if (round % 6 === 5) {
        for (const monkey of monkeys.slice(1)) {
          await assertParticipantInvariant(monkey, `prelock-${seed}-${round}-${monkey.name}`, false);
        }
        await expectNoBrokenSurface(organizerSession.page, `prelock-organizer-${seed}-${round}`, organizerSession);
      }
    }

    for (const monkey of monkeys.slice(1)) {
      await ensureParticipantReady(monkey, created.eventUrl);
      const voteButtons = await findVoteButtons(monkey.session.page);
      if (voteButtons.length > 0) {
        await voteButtons[0].click().catch(() => undefined);
      }
    }
    let currentLockedSlots = await organizerFinalize(organizerSession.page, created.slug, created.organizerToken, null, random);
    await expect(organizerSession.page.getByTestId('final-answer-card')).toBeVisible({ timeout: 10000 });

    const lockedSnapshots = new Map<string, VoteSnapshot>();
    for (const monkey of monkeys.slice(1)) {
      await monkey.session.page.reload();
      await assertParticipantInvariant(monkey, `post-lock-initial-${seed}-${monkey.name}`, true);
      lockedSnapshots.set(monkey.name, normalizeVoteSnapshot(api.getParticipantVotesByName(created.slug, monkey.name)));
    }

    for (let round = 0; round < 25; round += 1) {
      const actor = monkeys[Math.floor(random() * monkeys.length)];
      if (actor.role === 'organizer') {
        if (round === 12) {
          currentLockedSlots = await organizerFinalize(organizerSession.page, created.slug, created.organizerToken, currentLockedSlots, random);
          await expect(organizerSession.page.getByTestId('final-answer-card')).toBeVisible({ timeout: 10000 });
        } else {
          await organizerSession.page.reload().catch(() => undefined);
        }
      } else {
        await participantAction(actor, created.eventUrl, random, true);
      }
      if (round % 5 === 4) {
        for (const monkey of monkeys.slice(1)) {
          await assertParticipantInvariant(monkey, `postlock-${seed}-${round}-${monkey.name}`, true);
          expect(normalizeVoteSnapshot(api.getParticipantVotesByName(created.slug, monkey.name)), `locked votes should not change for ${monkey.name}`).toEqual(lockedSnapshots.get(monkey.name));
        }
      }
    }

    for (const monkey of monkeys.slice(1)) {
      await monkey.session.page.reload();
      await assertParticipantInvariant(monkey, `final-${seed}-${monkey.name}`, true);
      expect(normalizeVoteSnapshot(api.getParticipantVotesByName(created.slug, monkey.name)), `final locked votes should remain stable for ${monkey.name}`).toEqual(lockedSnapshots.get(monkey.name));
    }
    await expectNoBrokenSurface(organizerSession.page, `final-organizer-${seed}`, organizerSession);
  } finally {
    await Promise.all(monkeys.map((monkey) => monkey.session.context.close().catch(() => undefined)));
  }
}

test.describe('Ten monkey collaboration chaos', () => {
  test.describe.configure({ timeout: 180000 });

  for (const seed of [2026053001, 2026053002, 2026053003]) {
    test(`10 monkeys can create, vote, close, edit final time, and keep state valid (seed ${seed})`, async ({ browser }) => {
      await runTenMonkeyScenario(browser, seed);
    });
  }
});
