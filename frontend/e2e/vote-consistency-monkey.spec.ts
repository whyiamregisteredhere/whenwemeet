import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

type SlotVoteState = 'none' | 'available' | 'if_needed' | 'cannot_make';

const BROKEN_TEXT_PATTERNS = [
  /Something went wrong/i,
  /Worker threw exception/i,
  /undefined is not an object/i,
  /Failed to fetch/i,
  /availability must be an array/i,
  /NaN:NaN/
];

const TIMEZONE_OPTIONS = [
  { query: 'toronto', label: /Toronto/i, value: 'America/Toronto' },
  { query: 'berlin', label: /Berlin/i, value: 'Europe/Berlin' },
  { query: 'tokyo', label: /Tokyo/i, value: 'Asia/Tokyo' },
] as const;
const SYNC_IDLE_SETTLE_MS = 1700;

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
  options: {
    timezoneId: string;
    mobile?: boolean;
  }
): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId: options.timezoneId,
    viewport: options.mobile ? { width: 390, height: 844 } : undefined,
    isMobile: options.mobile ? true : undefined,
    hasTouch: options.mobile ? true : undefined
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('whenwemeet_locale', 'en');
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

function sortSlots(slots: Iterable<string>): string[] {
  return [...slots].sort((a, b) => a.localeCompare(b));
}

async function waitForStableVoteSave(page: Page): Promise<void> {
  await expect(page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('[data-testid="vote-save-status"][data-state="saving"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="vote-save-status"][data-state="local"]')).toHaveCount(0);
}

async function changeParticipantTimezone(page: Page, query: string, label: RegExp): Promise<void> {
  let trigger = page.locator('#participant-timezone-join, #participant-timezone-toolbar').first();
  if (!(await trigger.isVisible().catch(() => false))) {
    let changeTimezoneButton = page.getByRole('button', { name: 'Change timezone' }).first();
    if (!(await changeTimezoneButton.isVisible().catch(() => false))) {
      const moreOptions = page.locator('summary').filter({ hasText: 'More options' }).first();
      if (await moreOptions.isVisible().catch(() => false)) {
        await moreOptions.click();
      }
      changeTimezoneButton = page.getByRole('button', { name: 'Change timezone' }).first();
    }
    await expect(changeTimezoneButton).toBeVisible();
    await changeTimezoneButton.click();
    trigger = page.locator('#participant-timezone-join, #participant-timezone-toolbar').first();
  }
  await expect(trigger).toBeVisible();
  await trigger.click();

  const searchInput = page.getByPlaceholder('Search city, country, or timezone');
  await expect(searchInput).toBeVisible();
  await searchInput.fill(query);
  await page.locator('[role="dialog"]').last().getByRole('option', { name: label }).first().click();
  await expect(searchInput).toHaveCount(0);
}

async function desktopVoteSlotByIndex(page: Page, index: number) {
  return page.locator('[data-testid="availability-grid-surface"] [role="grid"] button[data-row][data-col]').nth(index);
}

async function compactVoteSlotByIndex(page: Page, index: number) {
  const buttons = page.getByTestId('availability-grid-surface').locator('button');
  const count = await buttons.count();
  let matched = -1;
  for (let i = 0; i < count; i += 1) {
    const button = buttons.nth(i);
    if (!(await button.isVisible().catch(() => false))) {
      continue;
    }
    const label = `${(await button.getAttribute('aria-label')) || ''} ${(await button.textContent()) || ''}`.trim();
    if (!/\d{1,2}:\d{2}-\d{1,2}:\d{2}/.test(label)) {
      continue;
    }
    matched += 1;
    if (matched === index) {
      return button;
    }
  }
  throw new Error(`No compact vote slot found for index ${index}`);
}

function applyDesktopModel(state: Map<string, SlotVoteState>, slot: string, brush: SlotVoteState): void {
  const current = state.get(slot) || 'none';
  state.set(slot, current === brush ? 'none' : brush);
}

function cycleState(current: SlotVoteState): SlotVoteState {
  if (current === 'none') return 'available';
  if (current === 'available') return 'if_needed';
  if (current === 'if_needed') return 'cannot_make';
  return 'none';
}

function assertVotesMatchModel(
  votes: { timezone: string; available: string[]; ifNeeded: string[]; cannotMake: string[] },
  expectedTimezone: string,
  expectedState: Map<string, SlotVoteState>
): void {
  const expectedAvailable = sortSlots(
    [...expectedState.entries()].filter(([, value]) => value === 'available').map(([slot]) => slot)
  );
  const expectedIfNeeded = sortSlots(
    [...expectedState.entries()].filter(([, value]) => value === 'if_needed').map(([slot]) => slot)
  );
  const expectedCannotMake = sortSlots(
    [...expectedState.entries()].filter(([, value]) => value === 'cannot_make').map(([slot]) => slot)
  );

  expect(votes.timezone).toBe(expectedTimezone);
  expect(votes.available).toEqual(expectedAvailable);
  expect(votes.ifNeeded).toEqual(expectedIfNeeded);
  expect(votes.cannotMake).toEqual(expectedCannotMake);
}

test.describe('Vote consistency monkey', () => {
  test('desktop rapid random voting stays consistent across brush changes, timezone changes, and reload', async ({ browser }) => {
    const api = new MockApiServer();
    const slug = api.seedOneTimeEvent({
      title: 'Desktop vote monkey',
      timezone: 'UTC',
      slotDurationMinutes: 30,
      allowIfNeeded: true,
      slots: [
        { date: '2026-01-12', time: '10:00' },
        { date: '2026-01-12', time: '10:30' },
        { date: '2026-01-12', time: '11:00' },
        { date: '2026-01-12', time: '11:30' }
      ]
    });
    const session = await createSession(browser, api, { timezoneId: 'UTC' });
    const expectedState = new Map<string, SlotVoteState>();
    const knownSlots = [
      '2026-01-12T10:00:00Z',
      '2026-01-12T10:30:00Z',
      '2026-01-12T11:00:00Z',
      '2026-01-12T11:30:00Z'
    ];
    for (const slot of knownSlots) {
      expectedState.set(slot, 'none');
    }
    const random = seededRandom(20260529);
    let brush: SlotVoteState = 'available';
    let expectedTimezone = 'UTC';

    try {
      await session.page.goto(`/e/${slug}`);
      await session.page.getByPlaceholder('Your name').fill('Desktop monkey');

      for (let step = 0; step < 42; step += 1) {
        const action = random();
        if (action < 0.18) {
          const nextBrush = (['available', 'if_needed', 'cannot_make'] as const)[Math.floor(random() * 3)];
          brush = nextBrush;
          const buttonName =
            nextBrush === 'available' ? 'Can make' : nextBrush === 'if_needed' ? 'If needed' : "Can't make";
          await session.page.getByRole('button', { name: buttonName, exact: true }).click();
        } else if (action < 0.88) {
          const slotIndex = Math.floor(random() * knownSlots.length);
          const slotButton = await desktopVoteSlotByIndex(session.page, slotIndex);
          await slotButton.click();
          applyDesktopModel(expectedState, knownSlots[slotIndex], brush);
        } else {
          await session.page.waitForTimeout(SYNC_IDLE_SETTLE_MS);
        }

        if (step % 6 === 5) {
          await expectNoBrokenSurface(session.page, `desktop-step-${step}`);
        }
        await session.page.waitForTimeout(Math.floor(random() * 120));
      }

      await waitForStableVoteSave(session.page);
      await expect(session.page.getByText('Saved ✓')).toHaveCount(0);

      const savedVotes = api.getParticipantVotesByName(slug, 'Desktop monkey');
      expect(savedVotes).not.toBeNull();
      assertVotesMatchModel(savedVotes!, expectedTimezone, expectedState);

      await session.page.reload();
      await waitForStableVoteSave(session.page);
      await expectNoBrokenSurface(session.page, 'desktop-after-reload');

      const reloadedVotes = api.getParticipantVotesByName(slug, 'Desktop monkey');
      expect(reloadedVotes).not.toBeNull();
      assertVotesMatchModel(reloadedVotes!, expectedTimezone, expectedState);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('mobile rapid random voting stays consistent across tap-cycling, bulk actions, timezone changes, and reload', async ({ browser }) => {
    const api = new MockApiServer();
    const slug = api.seedOneTimeEvent({
      title: 'Mobile vote monkey',
      timezone: 'UTC',
      slotDurationMinutes: 30,
      allowIfNeeded: true,
      slots: [
        { date: '2026-01-12', time: '10:00' },
        { date: '2026-01-12', time: '10:30' },
        { date: '2026-01-12', time: '11:00' },
        { date: '2026-01-12', time: '11:30' }
      ]
    });
    const session = await createSession(browser, api, { timezoneId: 'America/Toronto', mobile: true });
    const expectedState = new Map<string, SlotVoteState>();
    const knownSlots = [
      '2026-01-12T10:00:00Z',
      '2026-01-12T10:30:00Z',
      '2026-01-12T11:00:00Z',
      '2026-01-12T11:30:00Z'
    ];
    for (const slot of knownSlots) {
      expectedState.set(slot, 'none');
    }
    const random = seededRandom(20260530);
    let expectedTimezone = 'America/Toronto';

    try {
      await session.page.goto(`/e/${slug}`);
      await session.page.getByPlaceholder('Your name').fill('Mobile monkey');

      for (let step = 0; step < 44; step += 1) {
        const action = random();
        if (action < 0.58) {
          const slotIndex = Math.floor(random() * knownSlots.length);
          const slotButton = await compactVoteSlotByIndex(session.page, slotIndex);
          await slotButton.click();
          expectedState.set(knownSlots[slotIndex], cycleState(expectedState.get(knownSlots[slotIndex]) || 'none'));
        } else if (action < 0.72) {
          const clearAll = session.page.getByRole('button', { name: 'Clear this day' });
          if (await clearAll.count()) {
            await clearAll.click();
            for (const slot of knownSlots) {
              expectedState.set(slot, 'none');
            }
          }
        } else if (action < 0.86) {
          const markAll = session.page.getByRole('button', { name: 'Can make all day' });
          if (await markAll.count()) {
            await markAll.click();
            for (const slot of knownSlots) {
              expectedState.set(slot, 'available');
            }
          }
        } else if (action < 0.96) {
          const timezoneOption = TIMEZONE_OPTIONS[Math.floor(random() * TIMEZONE_OPTIONS.length)];
          expectedTimezone = timezoneOption.value;
          await changeParticipantTimezone(session.page, timezoneOption.query, timezoneOption.label);
        } else {
          await session.page.waitForTimeout(SYNC_IDLE_SETTLE_MS);
        }

        if (step % 6 === 5) {
          await expectNoBrokenSurface(session.page, `mobile-step-${step}`);
        }
        await session.page.waitForTimeout(Math.floor(random() * 100));
      }

      await waitForStableVoteSave(session.page);
      await expect(session.page.getByText('Saved ✓')).toHaveCount(0);

      const savedVotes = api.getParticipantVotesByName(slug, 'Mobile monkey');
      expect(savedVotes).not.toBeNull();
      assertVotesMatchModel(savedVotes!, expectedTimezone, expectedState);

      await session.page.reload();
      await waitForStableVoteSave(session.page);
      await expectNoBrokenSurface(session.page, 'mobile-after-reload');

      const reloadedVotes = api.getParticipantVotesByName(slug, 'Mobile monkey');
      expect(reloadedVotes).not.toBeNull();
      assertVotesMatchModel(reloadedVotes!, expectedTimezone, expectedState);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
