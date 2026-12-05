// Helpers for real-stack E2E tests (no mocked API). Every user gets an isolated browser
// context with the project's device profile plus its own timezone, and any uncaught page
// error or console error fails the test.
import { expect, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test';

export type User = {
  context: BrowserContext;
  page: Page;
  errors: string[];
  timezoneId: string;
};

const DEVICE_KEYS = ['viewport', 'screen', 'userAgent', 'deviceScaleFactor', 'isMobile', 'hasTouch'] as const;

// Known-benign console noise. Keep this list short and specific.
const IGNORED_PAGE_ERRORS = [/\/api\/events\/[^/]+\/long-poll\?.* due to access control checks\.$/];
const IGNORED_CONSOLE = [/Failed to load resource: the server responded with a status of 404/, /favicon/i];

export async function newUser(browser: Browser, testInfo: TestInfo, timezoneId: string): Promise<User> {
  const projectUse = testInfo.project.use as Record<string, unknown>;
  const device: Record<string, unknown> = {};
  for (const key of DEVICE_KEYS) {
    if (projectUse[key] !== undefined) device[key] = projectUse[key];
  }
  const context = await browser.newContext({
    ...device,
    baseURL: projectUse.baseURL as string,
    locale: 'en-US',
    timezoneId,
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('whenwemeet_locale', 'en');
    } catch {
      // Storage can be unavailable; tests that need it will fail on their own.
    }
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => {
    // WebKit reports a long-poll request cut off by a reload or context close as a page
    // error even though the app catches it (useEventData's long-poll loop).
    if (IGNORED_PAGE_ERRORS.some((pattern) => pattern.test(error.message))) return;
    errors.push(`pageerror: ${error.message}`);
  });
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (IGNORED_CONSOLE.some((pattern) => pattern.test(text))) return;
    errors.push(`console: ${text}`);
  });
  return { context, page, errors, timezoneId };
}

export async function closeAll(users: User[]): Promise<void> {
  for (const user of users) {
    await user.context.close().catch(() => undefined);
  }
}

export function expectNoErrors(...users: User[]): void {
  for (const user of users) {
    expect(user.errors, `browser errors for user in ${user.timezoneId}`).toEqual([]);
  }
}

/** Local calendar date (YYYY-MM-DD) as the page's own browser sees it, offset by N days. */
export async function localDay(page: Page, offsetDays = 0): Promise<string> {
  return page.evaluate((offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }, offsetDays);
}

export type CreatedEvent = {
  slug: string;
  url: string;
  event: Record<string, unknown>;
};

/** Text that must never be shown to a user: raw server errors or framework internals. */
export async function expectNoRawErrorText(page: Page): Promise<void> {
  const body = (await page.locator('body').innerText()).slice(0, 20_000);
  for (const pattern of [/<!DOCTYPE/i, /<html/i, /HTTP \d{3}/, /D1_ERROR/, /SQLITE/i, /TypeError/, /undefined is not/, /\[object Object\]/, /NaN/]) {
    expect(body, `page shows raw error text matching ${pattern}`).not.toMatch(pattern);
  }
}

export async function openCreate(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByLabel(/Title/).first()).toBeVisible();
}

/** Selects a one-time date in the create form's calendar, paging months as needed. */
export async function pickCalendarDay(page: Page, isoDay: string): Promise<void> {
  const grid = page.getByRole('grid', { name: 'Date picker' });
  await expect(grid).toBeVisible();
  const [year, month, day] = isoDay.split('-').map(Number);
  const target = new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' });
  for (let i = 0; i < 13; i += 1) {
    const label = await page.locator('form').getByText(/^[A-Z][a-z]+ \d{4}$/).first().textContent();
    if (label?.trim() === target) break;
    await page.getByRole('button', { name: 'Next month' }).click();
  }
  const cell = grid.locator('button[role="gridcell"]').filter({ hasText: new RegExp(`^${day}$`) });
  await cell.scrollIntoViewIfNeeded();
  await cell.click();
  await expect(cell).toHaveAttribute('aria-pressed', 'true');
}

export async function submitCreate(page: Page): Promise<CreatedEvent> {
  const responsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
  );
  await page.getByRole('button', { name: 'Create event' }).click();
  const response = await responsePromise;
  expect(response.status(), 'create event status').toBe(201);
  const payload = (await response.json()) as { slug: string; event?: Record<string, unknown> };
  const url = new URL(`/e/${payload.slug}`, page.url()).toString();
  return { slug: payload.slug, url, event: payload.event || {} };
}

export async function fetchEvent(page: Page, slug: string): Promise<Record<string, any>> {
  const response = await page.request.get(`/api/events/${slug}`);
  expect(response.ok()).toBeTruthy();
  const body = (await response.json()) as Record<string, any>;
  return (body.event as Record<string, any>) || body;
}

export function grid(page: Page) {
  return page.getByTestId('availability-grid-surface');
}

/** Vote slot buttons in the availability grid (mobile day pager and desktop matrix). */
export function slotButtons(page: Page) {
  return grid(page).locator('button[data-slot-start-utc]');
}

export async function joinAsVoter(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await expect(grid(page)).toBeVisible();
  const nameInput = page.getByPlaceholder('Your name');
  await expect(nameInput).toBeVisible();
  await nameInput.fill(name);
}

export async function toggleSlot(page: Page, index: number, expected: 'true' | 'false' = 'true'): Promise<void> {
  const slot = slotButtons(page).nth(index);
  await slot.scrollIntoViewIfNeeded();
  await slot.click();
  await expect(slot).toHaveAttribute('aria-pressed', expected);
}

/** Waits until the UI reports the voter's selections as stored (no pending save). */
export async function waitForSaved(page: Page): Promise<void> {
  await expect(page.locator('[data-testid="vote-save-status"][data-state="saved"]').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-testid="vote-save-status"]:is([data-state="saving"],[data-state="local"])')).toHaveCount(0, { timeout: 15_000 });
}

/** Asserts a day column/page with this label exists, paging through days on mobile layouts. */
export async function expectDayInGrid(page: Page, label: string): Promise<void> {
  const target = grid(page).getByText(label, { exact: true }).first();
  const next = page.getByRole('button', { name: 'Next day' });
  for (let i = 0; i < 14; i += 1) {
    if (await target.isVisible().catch(() => false)) return;
    if (!(await next.isVisible().catch(() => false)) || !(await next.isEnabled().catch(() => false))) break;
    await next.click();
  }
  await expect(target).toBeVisible();
}
