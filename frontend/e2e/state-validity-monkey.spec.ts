import type { Browser, BrowserContext, BrowserContextOptions, Locator, Page, Request } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

const BROKEN_TEXT_PATTERNS = [
  /Something went wrong/i,
  /Worker threw exception/i,
  /undefined is not an object/i,
  /Failed to fetch/i,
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

async function expectNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    root: document.documentElement.scrollWidth,
    body: document.body?.scrollWidth ?? 0,
    inner: window.innerWidth
  }));
  expect(Math.max(metrics.root, metrics.body), `${label}: horizontal overflow root=${metrics.root} body=${metrics.body} inner=${metrics.inner}`).toBeLessThanOrEqual(metrics.inner + 2);
}

function isApiLikeUrl(url: string): boolean {
  return url.includes('/api/') || url.includes('/e/') || url.includes('/s/');
}

async function assertNoAsyncFailures(label: string, pageErrors: string[], requestFailures: string[]): Promise<void> {
  expect(pageErrors, `${label}: page errors`).toEqual([]);
  expect(requestFailures, `${label}: request failures`).toEqual([]);
}

async function findRecoverableVoteButtons(page: Page): Promise<Locator[]> {
  const buttons = page.getByTestId('availability-grid-surface').locator('button');
  const count = await buttons.count();
  const matches: Locator[] = [];
  for (let i = 0; i < count; i += 1) {
    const button = buttons.nth(i);
    if (!(await button.isVisible().catch(() => false))) {
      continue;
    }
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

async function visible(locator: Locator): Promise<boolean> {
  return (await locator.count().catch(() => 0)) > 0 && (await locator.first().isVisible().catch(() => false));
}

async function assertCreateInvariants(page: Page, label: string, mobile: boolean): Promise<void> {
  const createForm = page.getByTestId('create-event-form');
  if (!(await visible(createForm))) {
    const eventReady = page.getByRole('heading', { name: 'Event ready' });
    if (await visible(eventReady)) {
      await expect(page.getByText('Share this link:')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Copy link' })).toBeVisible();
    }
    return;
  }

  await expect(page.getByTestId('event-type-recurring-btn')).toBeVisible();
  await expect(page.getByTestId('event-type-one-time-btn')).toBeVisible();

  const oneTimeVisible = await visible(page.getByTestId('create-scheduling-basics-row'));
  const recurringVisible = await visible(page.getByTestId('recurring-weekday-main-group'));
  expect(Number(oneTimeVisible) + Number(recurringVisible), `${label}: exactly one scheduling mode visible`).toBe(1);

  if (mobile) {
    await expectNoHorizontalOverflow(page, label);
    return;
  }

  await expect(page.getByRole('button', { name: /Create event|Create and share|Creating/ }).first()).toBeVisible();
}

async function assertEventInvariants(page: Page, label: string, mobile: boolean): Promise<void> {
  await expect(page.locator('main')).toBeVisible();
  const grid = page.getByTestId('availability-grid-surface');
  if (await visible(grid)) {
    const syncingVisible = await page.locator('[data-testid="vote-save-status"][data-state="local"]').count();
    const savingVisible = await page.locator('[data-testid="vote-save-status"][data-state="saving"]').count();
    const savedVisible = await page.locator('[data-testid="vote-save-status"][data-state="saved"]').count();
    const visibleCount = Number(syncingVisible > 0) + Number(savingVisible > 0) + Number(savedVisible > 0);
    expect(visibleCount, `${label}: only one sync status visible at once`).toBeLessThanOrEqual(1);

    if (mobile) {
      const compactBrush = page.getByTestId('compact-vote-brush-controls');
      const desktopBrush = page.getByTestId('vote-brush-controls');
      expect(await compactBrush.count().catch(() => 0), `${label}: compact mobile should not show vote brush controls`).toBe(0);
      expect(await desktopBrush.count().catch(() => 0), `${label}: mobile should not show desktop vote brush controls`).toBe(0);
      await expectNoHorizontalOverflow(page, label);
    }
  }
}

async function pickRandomVisibleMainControl(page: Page, random: () => number): Promise<Locator | null> {
  const controls = page.locator('main button, main summary, main [role="button"], main [role="tab"], main input:not([type="hidden"]), main textarea, main select');
  // One pass in the page. Checking each control with its own isVisible/isEnabled/getAttribute
  // round trips cost thousands of calls per walk on busy pages and ran past the test timeout on CI.
  const eligible = await controls
    .evaluateAll((nodes) =>
      nodes.flatMap((node, index) => {
        const el = node as HTMLElement;
        const style = window.getComputedStyle(el);
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0 || style.visibility === 'hidden') return [];
        if (el.matches(':disabled') || el.getAttribute('aria-disabled') === 'true') return [];
        const href = el.getAttribute('href');
        if (href && (href.startsWith('mailto:') || href.startsWith('http'))) return [];
        return [index];
      })
    )
    .catch(() => [] as number[]);
  if (eligible.length === 0) {
    return null;
  }
  return controls.nth(eligible[Math.floor(random() * eligible.length)]);
}

async function performRandomAction(page: Page, random: () => number, label: string): Promise<void> {
  const target = await pickRandomVisibleMainControl(page, random);
  if (!target) {
    return;
  }
  const tagName = (await target.evaluate((node) => node.tagName.toLowerCase()).catch(() => '')) || '';
  const type = ((await target.getAttribute('type').catch(() => null)) || '').toLowerCase();

  if (tagName === 'select') {
    const values = await target.locator('option').evaluateAll((options) =>
      options.map((option) => (option as HTMLOptionElement).value).filter((value) => value !== '')
    ).catch(() => [] as string[]);
    if (values.length > 0) {
      const nextValue = values[Math.floor(random() * values.length)];
      await target.selectOption(nextValue, { timeout: 500 }).catch(() => undefined);
    }
    return;
  }

  if (tagName === 'input' || tagName === 'textarea') {
    if (type === 'checkbox' || type === 'radio') {
      await target.click({ timeout: 500 }).catch(() => undefined);
      return;
    }
    if (type === 'date') {
      const values = ['2026-01-10', '2026-01-12', '2026-01-15'];
      await target.fill(values[Math.floor(random() * values.length)], { timeout: 500 }).catch(() => undefined);
      return;
    }
    const ariaLabel = ((await target.getAttribute('aria-label').catch(() => null)) || '').toLowerCase();
    const placeholder = ((await target.getAttribute('placeholder').catch(() => null)) || '').toLowerCase();
    let value = `chaos-${label}-${Math.floor(random() * 1000)}`;
    if (ariaLabel.includes('timezone') || placeholder.includes('timezone') || placeholder.includes('city')) {
      const tzQueries = ['toronto', 'berlin', 'tokyo', 'utc'];
      value = tzQueries[Math.floor(random() * tzQueries.length)];
    } else if (ariaLabel.includes('voting passcode') || type === 'password') {
      const passcodes = ['', 'short', 'verysecurepass', '12345678'];
      value = passcodes[Math.floor(random() * passcodes.length)];
    } else if (ariaLabel.includes('custom event url')) {
      const slugs = ['', 'team-sync', 'bad slug !', 'x'];
      value = slugs[Math.floor(random() * slugs.length)];
    }
    await target.fill(value, { timeout: 500 }).catch(() => undefined);
    return;
  }

  await target.click({ timeout: 500 }).catch(() => undefined);
}

async function randomChaosWalk(
  page: Page,
  seed: number,
  steps: number,
  label: string,
  mobile: boolean,
  pageErrors: string[],
  requestFailures: string[],
  mode: 'create' | 'event'
): Promise<void> {
  const random = seededRandom(seed);
  for (let i = 0; i < steps; i += 1) {
    await performRandomAction(page, random, `${label}-${i}`);
    if (random() < 0.25) {
      await page.waitForTimeout(Math.floor(30 + random() * 90));
    }
    if (i % 5 === 4) {
      await expectNoBrokenSurface(page, `${label}-step-${i}`);
      await assertNoAsyncFailures(`${label}-step-${i}`, pageErrors, requestFailures);
      if (mode === 'create') {
        await assertCreateInvariants(page, `${label}-step-${i}`, mobile);
      } else {
        await assertEventInvariants(page, `${label}-step-${i}`, mobile);
      }
    }
  }
}

async function finalizeSimpleCreate(page: Page, title: string): Promise<string> {
  await page.goto('/');
  await expect(page.getByTestId('create-event-form')).toBeVisible();
  await page.getByTestId('event-type-one-time-btn').click();
  await page.getByLabel('Title (optional)').fill(title);
  const specificTimes = page.getByRole('button', { name: 'Pick specific times instead' });
  if (await visible(specificTimes)) {
    await specificTimes.click();
  }
  const slotButtons = page.locator('button[title^="Start slot"]');
  await expect(slotButtons.first()).toBeVisible();
  await slotButtons.first().click();
  const responsePromise = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events');
  await page.getByRole('button', { name: 'Create event' }).click();
  const response = await responsePromise;
  expect(response.status()).toBe(201);
  const payload = (await response.json()) as { slug: string };
  expect(payload.slug).toBeTruthy();
  return payload.slug;
}

async function recoverParticipantVote(page: Page, slug: string, name: string): Promise<void> {
  await page.goto(`/e/${slug}`);
  await expect(page.locator('main')).toBeVisible();
  await page.waitForTimeout(200);
  const nameField = page.locator('input[placeholder="Your name"], [data-testid="participant-identity-panel"] input[type="text"]').first();
  if (await visible(nameField)) {
    await nameField.fill(name).catch(() => undefined);
    await expect(nameField).toHaveValue(name);
  }
  let voteButtons = await findRecoverableVoteButtons(page);
  let clicked = 0;
  for (let i = 0; i < voteButtons.length && clicked < 2; i += 1) {
    await voteButtons[i].click().catch(() => undefined);
    clicked += 1;
    await page.waitForTimeout(80);
  }
  await expect(page.locator('[data-testid="vote-save-status"]:is([data-state="saving"],[data-state="local"])')).toBeVisible({ timeout: 3000 }).catch(() => undefined);
  try {
    await expect(page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 10000 });
    return;
  } catch {
    voteButtons = await findRecoverableVoteButtons(page);
    for (let i = 0; i < voteButtons.length && i < 2; i += 1) {
      await voteButtons[i].click().catch(() => undefined);
      await page.waitForTimeout(100);
    }
    await expect(page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 10000 });
  }
}

test.describe('State validity monkey', () => {
  test.describe.configure({ timeout: 120000 });
  test('desktop create surface survives random active-control clicks and still recovers to a valid create flow', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {});
    const pageErrors: string[] = [];
    const requestFailures: string[] = [];

    session.page.on('pageerror', (error) => pageErrors.push(error.message));
    session.page.on('requestfailed', (request: Request) => {
      const url = request.url();
      const failureText = request.failure()?.errorText?.toLowerCase() || '';
      if (isApiLikeUrl(url) && !failureText.includes('aborted') && !failureText.includes('cancel')) {
        requestFailures.push(`${request.method()} ${url}`);
      }
    });

    try {
      await session.page.goto('/');
      await randomChaosWalk(session.page, 2026052901, 25, 'create-desktop', false, pageErrors, requestFailures, 'create');
      const slug = await finalizeSimpleCreate(session.page, 'State monkey desktop final');
      await expectNoBrokenSurface(session.page, 'create-desktop-final');
      expect(slug).toBeTruthy();
      await assertNoAsyncFailures('create-desktop-final', pageErrors, requestFailures);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('mobile create surface survives random active-control clicks without invalid layout states and still recovers', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });
    const pageErrors: string[] = [];
    const requestFailures: string[] = [];

    session.page.on('pageerror', (error) => pageErrors.push(error.message));
    session.page.on('requestfailed', (request: Request) => {
      const url = request.url();
      const failureText = request.failure()?.errorText?.toLowerCase() || '';
      if (isApiLikeUrl(url) && !failureText.includes('aborted') && !failureText.includes('cancel')) {
        requestFailures.push(`${request.method()} ${url}`);
      }
    });

    try {
      await session.page.goto('/');
      await randomChaosWalk(session.page, 2026052902, 40, 'create-mobile', true, pageErrors, requestFailures, 'create');
      const slug = await finalizeSimpleCreate(session.page, 'State monkey mobile final');
      await expectNoBrokenSurface(session.page, 'create-mobile-final');
      await expectNoHorizontalOverflow(session.page, 'create-mobile-final');
      expect(slug).toBeTruthy();
      await assertNoAsyncFailures('create-mobile-final', pageErrors, requestFailures);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('desktop event surface survives random active-control clicks and still recovers to a valid saved vote', async ({ browser }) => {
    const api = new MockApiServer();
    const slug = api.seedOneTimeEvent({
      title: 'State monkey desktop event',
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
    const session = await createSession(browser, api, {});
    const pageErrors: string[] = [];
    const requestFailures: string[] = [];

    session.page.on('pageerror', (error) => pageErrors.push(error.message));
    session.page.on('requestfailed', (request: Request) => {
      const url = request.url();
      const failureText = request.failure()?.errorText?.toLowerCase() || '';
      if (isApiLikeUrl(url) && !failureText.includes('aborted') && !failureText.includes('cancel')) {
        requestFailures.push(`${request.method()} ${url}`);
      }
    });

    try {
      await session.page.goto(`/e/${slug}`);
      await randomChaosWalk(session.page, 2026052903, 40, 'event-desktop', false, pageErrors, requestFailures, 'event');
      await recoverParticipantVote(session.page, slug, 'State monkey desktop');
      await expectNoBrokenSurface(session.page, 'event-desktop-final');
      await assertNoAsyncFailures('event-desktop-final', pageErrors, requestFailures);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('mobile event surface survives random active-control clicks without invalid layout states and still recovers', async ({ browser }) => {
    const api = new MockApiServer();
    const slug = api.seedOneTimeEvent({
      title: 'State monkey mobile event',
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
    const session = await createSession(browser, api, {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      timezoneId: 'America/Toronto'
    });
    const pageErrors: string[] = [];
    const requestFailures: string[] = [];

    session.page.on('pageerror', (error) => pageErrors.push(error.message));
    session.page.on('requestfailed', (request: Request) => {
      const url = request.url();
      const failureText = request.failure()?.errorText?.toLowerCase() || '';
      if (isApiLikeUrl(url) && !failureText.includes('aborted') && !failureText.includes('cancel')) {
        requestFailures.push(`${request.method()} ${url}`);
      }
    });

    try {
      await session.page.goto(`/e/${slug}`);
      await randomChaosWalk(session.page, 2026052904, 30, 'event-mobile', true, pageErrors, requestFailures, 'event');
      await recoverParticipantVote(session.page, slug, 'State monkey mobile');
      await expectNoBrokenSurface(session.page, 'event-mobile-final');
      await expectNoHorizontalOverflow(session.page, 'event-mobile-final');
      await assertNoAsyncFailures('event-mobile-final', pageErrors, requestFailures);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
