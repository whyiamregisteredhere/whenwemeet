import type { Browser, BrowserContext, BrowserContextOptions, Locator, Page, Request } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
  errors: string[];
  requestFailures: string[];
};

type Scenario = {
  id: string;
  title: string;
  eventPayload: Record<string, unknown>;
  anonymous: boolean;
  passcode?: string;
  requireContact?: boolean;
  requireComment?: boolean;
  allowIfNeeded: boolean;
};

const BROKEN_TEXT_PATTERNS = [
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

const SCENARIOS: Scenario[] = [
  {
    id: 'anonymous-if-needed',
    title: 'Anonymous if-needed voting',
    eventPayload: {
      event_type: 'one_time',
      event_timezone: 'UTC',
      slot_duration_minutes: 30,
      allow_if_needed: true,
      anonymous_mode: true,
      proposed_slots: [
        { date: '2026-06-04', time: '18:00' },
        { date: '2026-06-04', time: '18:30' },
        { date: '2026-06-04', time: '19:00' },
        { date: '2026-06-04', time: '19:30' }
      ]
    },
    anonymous: true,
    allowIfNeeded: true,
  },
  {
    id: 'passcode-contact-comment',
    title: 'Protected detailed voting',
    eventPayload: {
      event_type: 'one_time',
      event_timezone: 'UTC',
      slot_duration_minutes: 30,
      allow_if_needed: false,
      anonymous_mode: false,
      require_contact: true,
      contact_label: 'Email',
      require_comment: true,
      comment_label: 'Project role',
      access_passcode: 'team-secret-123',
      proposed_slots: [
        { date: '2026-06-05', time: '15:00' },
        { date: '2026-06-05', time: '15:30' },
        { date: '2026-06-05', time: '16:00' },
        { date: '2026-06-05', time: '16:30' }
      ]
    },
    anonymous: false,
    passcode: 'team-secret-123',
    requireContact: true,
    requireComment: true,
    allowIfNeeded: false,
  },
  {
    id: 'contact-and-if-needed',
    title: 'Contact-first flexible voting',
    eventPayload: {
      event_type: 'one_time',
      event_timezone: 'UTC',
      slot_duration_minutes: 30,
      allow_if_needed: true,
      anonymous_mode: false,
      require_contact: true,
      contact_label: 'WhatsApp',
      proposed_slots: [
        { date: '2026-06-06', time: '11:00' },
        { date: '2026-06-06', time: '11:30' },
        { date: '2026-06-06', time: '12:00' },
        { date: '2026-06-06', time: '12:30' }
      ]
    },
    anonymous: false,
    requireContact: true,
    allowIfNeeded: true,
  }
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
    Object.defineProperty(window, 'EventSource', {
      configurable: true,
      value: undefined,
    });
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

async function createAdvancedEvent(page: Page, scenario: Scenario): Promise<{ slug: string; organizerToken: string; eventUrl: string }> {
  if (!page.url().startsWith('http')) {
    await page.goto('/');
  }
  const payload = await page.evaluate(async ({ title, eventPayload }) => {
    const response = await fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, ...eventPayload })
    });
    if (!response.ok) {
      throw new Error(`Create failed: ${response.status}`);
    }
    return response.json() as Promise<{ slug: string; organizer_token: string }>;
  }, { title: scenario.title, eventPayload: scenario.eventPayload });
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
  for (const pattern of BROKEN_TEXT_PATTERNS) {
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

async function visible(locator: Locator): Promise<boolean> {
  return (await locator.count().catch(() => 0)) > 0 && (await locator.first().isVisible().catch(() => false));
}

async function findVoteButtons(page: Page): Promise<Locator[]> {
  // Only time slots: the paint-type toggles (Can make / If needed / Can't make) in the same
  // surface also carry aria-pressed, and tapping one casts no vote.
  const buttons = page.getByTestId('availability-grid-surface').locator('button[data-slot-start-utc]');
  const count = await buttons.count();
  const result: Locator[] = [];
  for (let i = 0; i < count; i += 1) {
    const button = buttons.nth(i);
    if (await button.isVisible().catch(() => false)) result.push(button);
  }
  return result;
}

async function fillVotingPrerequisites(page: Page, scenario: Scenario, name: string, organizer = false): Promise<void> {
  if (!organizer && !scenario.anonymous) {
    const nameField = page.locator('input[placeholder="Your name"], [data-testid="participant-identity-panel"] input[type="text"]').first();
    if (await visible(nameField)) {
      await nameField.fill(name);
    }
  }
  if (!organizer && scenario.passcode) {
    const passcodeField = page.locator('input[type="password"]').first();
    if (await visible(passcodeField)) {
      await passcodeField.fill(scenario.passcode);
    }
  }
  if (!organizer && scenario.requireContact) {
    const contactField = page.locator('input[placeholder="Email, WhatsApp, phone"]').first();
    if (await visible(contactField)) {
      const value = /email/i.test(String((scenario.eventPayload as any).contact_label || '')) ? `${name.toLowerCase()}@example.com` : `@${name.toLowerCase()}`;
      await contactField.fill(value);
    }
  }
  if (!organizer && scenario.requireComment) {
    const noteField = page.locator('textarea[placeholder="Short note for the organizer"]').first();
    if (await visible(noteField)) {
      await noteField.fill(`${name} note`);
    }
  }
}

async function fetchOwnVotes(page: Page, slug: string) {
  return page.evaluate(async ({ eventSlug }) => {
    const raw = window.localStorage.getItem(`whenwemeet:participant:${eventSlug}`);
    const parsed = raw ? JSON.parse(raw) as { participantId?: string; editToken?: string } : null;
    if (!parsed?.participantId) {
      return null;
    }
    const response = await fetch(`/api/events/${eventSlug}`, {
      headers: {
        'X-Participant-Id': parsed.participantId,
        ...(parsed.editToken ? { 'X-Edit-Token': parsed.editToken } : {}),
      }
    });
    if (!response.ok) {
      throw new Error(`Own votes fetch failed: ${response.status}`);
    }
    const payload = await response.json() as {
      my_availability: string[];
      my_if_needed_availability?: string[];
      my_cannot_make_availability?: string[];
    };
    return {
      available: [...(payload.my_availability || [])].sort((a, b) => a.localeCompare(b)),
      ifNeeded: [...(payload.my_if_needed_availability || [])].sort((a, b) => a.localeCompare(b)),
      cannotMake: [...(payload.my_cannot_make_availability || [])].sort((a, b) => a.localeCompare(b)),
    };
  }, { eventSlug: slug });
}

// Must exceed the app's vote save debounce (VOTE_SAVE_DEBOUNCE_MS = 1500 in useVoting.ts);
// checking earlier sees the local-only draft and reloads before the first save is sent.
const SYNC_IDLE_SETTLE_MS = 1700;
// Under parallel load the debounced join + save can land well after the debounce, so wait
// for the sync indicators to clear before treating the draft as stuck on this device.
const SYNC_SETTLE_TIMEOUT_MS = 8000;

async function waitForVoteSync(page: Page): Promise<void> {
  await page.waitForTimeout(SYNC_IDLE_SETTLE_MS);
  const syncing = page.locator('[data-testid="vote-save-status"][data-state="saving"]');
  const localOnly = page.locator('[data-testid="vote-save-status"][data-state="local"]');
  await expect
    .poll(async () => !(await visible(syncing)) && !(await visible(localOnly)), { timeout: SYNC_SETTLE_TIMEOUT_MS })
    .toBe(true)
    .catch(() => undefined);
  if (await visible(localOnly)) {
    await page.reload();
    await page.waitForTimeout(1250);
    if (await visible(syncing)) {
      await expect(syncing).not.toBeVisible({ timeout: 5000 });
    }
  }
}

async function ensureActorHasPersistedVote(page: Page, eventUrl: string, slug: string, scenario: Scenario, name: string, organizer = false): Promise<void> {
  if (!page.url().includes('/e/')) {
    await page.goto(eventUrl);
  }
  await fillVotingPrerequisites(page, scenario, name, organizer);
  const gridSurface = page.getByTestId('availability-grid-surface');
  await expect(gridSurface).toBeVisible();
  await gridSurface.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  const voteButtons = await findVoteButtons(page);
  expect(voteButtons.length, `${name}: expected at least one vote button`).toBeGreaterThan(0);
  await voteButtons[0].click();
  await waitForVoteSync(page);
  const ownVotes = await fetchOwnVotes(page, slug).catch(() => null);
  expect(ownVotes, `${name}: expected participant credentials after first persisted vote`).not.toBeNull();
  expect(
    (ownVotes?.available.length || 0) + (ownVotes?.ifNeeded.length || 0) + (ownVotes?.cannotMake.length || 0),
    `${name}: expected at least one persisted vote after bootstrap`
  ).toBeGreaterThan(0);
}

async function participantMonkeyVote(page: Page, eventUrl: string, slug: string, scenario: Scenario, name: string, random: () => number, organizer = false): Promise<void> {
  if (!page.url().includes('/e/')) {
    await page.goto(eventUrl);
  }
  await fillVotingPrerequisites(page, scenario, name, organizer);
  const action = Math.floor(random() * 5);
  if (action === 0) {
    const voteButtons = await findVoteButtons(page);
    if (voteButtons.length > 0) {
      const button = voteButtons[Math.floor(random() * voteButtons.length)];
      const taps = 1 + Math.floor(random() * (scenario.allowIfNeeded ? 3 : 2));
      for (let i = 0; i < taps; i += 1) {
        await button.click().catch(() => undefined);
        if (random() < 0.5) {
          await page.waitForTimeout(20 + Math.floor(random() * 60));
        }
      }
    }
    return;
  }
  if (action === 1) {
    const clearAll = page.getByRole('button', { name: 'Clear this day' }).first();
    if (await visible(clearAll)) {
      await clearAll.click().catch(() => undefined);
      return;
    }
  }
  if (action === 2) {
    const markAll = page.getByRole('button', { name: 'Can make all day' }).first();
    if (await visible(markAll)) {
      await markAll.click().catch(() => undefined);
      return;
    }
  }
  if (action === 3) {
    const tzToggle = page.getByRole('button', { name: /Change timezone|Hide options/ }).first();
    if (await visible(tzToggle)) {
      await tzToggle.click().catch(() => undefined);
      const search = page.getByLabel('Search timezone').first();
      if (await visible(search)) {
        const query = ['toronto', 'berlin', 'tokyo', 'utc'][Math.floor(random() * 4)];
        await search.fill(query).catch(() => undefined);
        const option = page.locator('.timezone-picker-panel button').first();
        if (await visible(option)) {
          await option.click().catch(() => undefined);
        }
      }
      return;
    }
  }
  await page.reload().catch(() => undefined);
  await fetchOwnVotes(page, slug).catch(() => null);
}

async function assertScenarioInvariant(page: Page, slug: string, scenario: Scenario, label: string, session: Session, mobile: boolean, shouldHaveCredentials: boolean) {
  await expectNoBrokenSurface(page, label, session);
  if (mobile) {
    await expectNoHorizontalOverflow(page, label);
    expect(await page.getByTestId('vote-brush-controls').count().catch(() => 0), `${label}: mobile vote brush leakage`).toBe(0);
  }
  if (scenario.anonymous) {
    expect(await page.locator('input[placeholder="Your name"]').count().catch(() => 0), `${label}: anonymous mode should hide name input`).toBe(0);
  }
  if (!scenario.allowIfNeeded) {
    expect(await page.getByRole('button', { name: 'If needed', exact: true }).count().catch(() => 0), `${label}: no-if-needed should hide brush option`).toBe(0);
  }
  await waitForVoteSync(page);
  const ownVotes = await fetchOwnVotes(page, slug).catch(() => null);
  if (shouldHaveCredentials) {
    expect(ownVotes, `${label}: should have participant credentials`).not.toBeNull();
  }
  if (!scenario.allowIfNeeded && ownVotes) {
    expect(ownVotes.ifNeeded, `${label}: no-if-needed scenario should never save if-needed votes`).toEqual([]);
  }
}

async function runScenario(browser: Browser, scenario: Scenario, seed: number): Promise<void> {
  const api = new MockApiServer();
  const random = seededRandom(seed);
  const organizer = await createSession(browser, api, {});
  const created = await createAdvancedEvent(organizer.page, scenario);
  await organizer.page.goto(created.eventUrl);

  const participants = [
    { name: 'Desktop voter', session: await createSession(browser, api, { timezoneId: 'America/Toronto' }), mobile: false },
    { name: 'Mobile voter', session: await createSession(browser, api, { timezoneId: 'Europe/Berlin', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), mobile: true },
    { name: 'Tablet voter', session: await createSession(browser, api, { timezoneId: 'Asia/Tokyo', viewport: { width: 834, height: 1194 }, isMobile: true, hasTouch: true }), mobile: true },
  ];

  try {
    await fillVotingPrerequisites(organizer.page, scenario, 'Organizer', true);
    for (const participant of participants) {
      await participant.session.page.goto(created.eventUrl);
      await fillVotingPrerequisites(participant.session.page, scenario, participant.name, false);
    }
    await ensureActorHasPersistedVote(organizer.page, created.eventUrl, created.slug, scenario, 'Organizer', true);
    for (const participant of participants) {
      await ensureActorHasPersistedVote(participant.session.page, created.eventUrl, created.slug, scenario, participant.name, false);
    }

    for (let round = 0; round < 20; round += 1) {
      if (random() < 0.3) {
        await participantMonkeyVote(organizer.page, created.eventUrl, created.slug, scenario, 'Organizer', random, true);
      }
      const actor = participants[Math.floor(random() * participants.length)];
      await participantMonkeyVote(actor.session.page, created.eventUrl, created.slug, scenario, actor.name, random, false);
      if (round % 5 === 4) {
        await assertScenarioInvariant(organizer.page, created.slug, scenario, `${scenario.id}-organizer-${round}`, organizer, false, true);
        for (const participant of participants) {
          await assertScenarioInvariant(participant.session.page, created.slug, scenario, `${scenario.id}-${participant.name}-${round}`, participant.session, participant.mobile, true);
        }
      }
    }
  } finally {
    await Promise.all([organizer.context.close(), ...participants.map((participant) => participant.session.context.close())].map((promise) => promise.catch(() => undefined)));
  }
}

test.describe('Advanced settings voting monkey', () => {
  test.describe.configure({ timeout: 120000 });
  for (const scenario of SCENARIOS) {
    for (const seed of [2026053101, 2026053102]) {
      test(`${scenario.id} stays valid for organizer and participants (seed ${seed})`, async ({ browser }) => {
        await runScenario(browser, scenario, seed);
      });
    }
  }
});
