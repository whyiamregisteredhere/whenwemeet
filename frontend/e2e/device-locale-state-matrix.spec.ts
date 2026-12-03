import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type { Browser, BrowserContext, BrowserContextOptions, Page, TestInfo } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { TRANSLATIONS_BY_LOCALE, type TranslatedLocale } from '../src/lib/translations';
import { MockApiServer } from './support/mockApi';

const FIXED_NOW = Date.UTC(2026, 0, 15, 12, 0, 0);
const OUT_DIR = process.env.UIUX_OUT_DIR
  ? resolve(process.cwd(), process.env.UIUX_OUT_DIR)
  : resolve(process.cwd(), '..', '.cache', 'uiux-catalog', `${new Date().toISOString().slice(0, 10)}-device-locale-state-matrix`);
const MATRIX_LOCALES = ['en', 'uk', 'es', 'de', 'fr', 'pt-BR', 'zh-Hans', 'hi', 'pl'] as const;

type LocaleCode = (typeof MATRIX_LOCALES)[number];
type Session = {
  context: BrowserContext;
  page: Page;
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function createContextOptions(testInfo: TestInfo): BrowserContextOptions {
  const projectUse = (testInfo.project.use ?? {}) as BrowserContextOptions;
  return {
    ...projectUse,
    locale: 'en-US',
    timezoneId: 'UTC'
  };
}

async function createSession(browser: Browser, testInfo: TestInfo, api: MockApiServer): Promise<Session> {
  const context = await browser.newContext(createContextOptions(testInfo));
  await context.addInitScript((fixedNow) => {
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
    try {
      if (!window.localStorage.getItem('when2plan_locale')) {
        window.localStorage.setItem('when2plan_locale', 'en');
      }
    } catch {
      // ignore local storage setup failures in tests
    }
  }, FIXED_NOW);
  await api.install(context);
  const page = await context.newPage();
  return { context, page };
}

async function ensureNoTransportError(page: Page, label: string): Promise<void> {
  const bodyText = await page.evaluate(() => document.body?.innerText || '');
  expect(bodyText.includes('Failed to fetch') || bodyText.includes('Load failed'), `${label}: transport error frame`).toBeFalsy();
}

async function ensureNoHorizontalOverflow(page: Page, label: string): Promise<void> {
  const overflowPx = await page.evaluate(() =>
    Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)
  );
  expect(overflowPx, `${label}: horizontal overflow ${overflowPx}px`).toBeLessThanOrEqual(1);
}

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

async function shot(page: Page, testInfo: TestInfo, locale: LocaleCode, state: string): Promise<void> {
  const projectDir = join(OUT_DIR, testInfo.project.name);
  await mkdir(projectDir, { recursive: true });
  await stabilize(page);
  await page.screenshot({
    path: join(projectDir, `${locale}-${state}.png`),
    fullPage: true
  });
}

async function setLocale(page: Page, locale: LocaleCode): Promise<void> {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.evaluate((nextLocale) => {
    window.localStorage.setItem('when2plan_locale', nextLocale);
  }, locale);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
}

async function seedEvent(page: Page, title: string): Promise<{ slug: string; organizerToken: string }> {
  return page.evaluate(async ({ eventTitle }) => {
    const maxAttempts = 5;
    let lastError = 'unknown';
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const response = await fetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: eventTitle,
          event_type: 'one_time',
          event_timezone: 'America/Toronto',
          slot_duration_minutes: 30,
          allow_if_needed: true,
          proposed_slots: [
            { date: '2026-01-05', time: '09:00' },
            { date: '2026-01-05', time: '09:30' },
            { date: '2026-01-06', time: '09:00' }
          ]
        })
      });
      const text = await response.text();
      if (response.ok) {
        const payload = JSON.parse(text || '{}') as { slug: string; organizer_token: string };
        return { slug: payload.slug, organizerToken: payload.organizer_token };
      }
      lastError = `${response.status}: ${text}`;
      if (response.status !== 429 || attempt === maxAttempts) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 200));
    }
    throw new Error(`Failed to seed event: ${lastError}`);
  }, { eventTitle: title });
}

async function setOrganizerAuth(page: Page, slug: string, organizerToken: string): Promise<void> {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(({ eventSlug, token }) => {
    const key = `commontime:org:${eventSlug}`;
    window.localStorage.setItem(key, token);
    const cookieKey = `ct_${encodeURIComponent(key)}`;
    document.cookie = `${cookieKey}=${encodeURIComponent(token)}; Max-Age=${3650 * 24 * 60 * 60}; Path=/; SameSite=Lax`;
  }, { eventSlug: slug, token: organizerToken });
}

async function clearOrganizerAuth(page: Page, slug: string): Promise<void> {
  await page.evaluate((eventSlug) => {
    const key = `commontime:org:${eventSlug}`;
    window.localStorage.removeItem(key);
    const cookieKey = `ct_${encodeURIComponent(key)}`;
    document.cookie = `${cookieKey}=; Max-Age=0; Path=/; SameSite=Lax`;
  }, slug);
}

async function finalizeWithFirstSlot(page: Page, slug: string, organizerToken: string): Promise<void> {
  await page.evaluate(async ({ eventSlug, token }) => {
    const eventResponse = await fetch(`/api/events/${eventSlug}`, {
      headers: { 'X-Organizer-Token': token }
    });
    if (!eventResponse.ok) {
      throw new Error(`Failed to load event view before finalize: ${eventResponse.status}`);
    }
    const eventPayload = (await eventResponse.json()) as { slots?: Array<{ slot_start_utc: string }> };
    const firstSlot = eventPayload.slots?.[0]?.slot_start_utc;
    if (!firstSlot) {
      throw new Error('No slot available to finalize');
    }

    const maxAttempts = 5;
    let lastError = 'unknown';
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const lockResponse = await fetch(`/api/events/${eventSlug}/lock`, {
        method: 'POST',
        headers: {
          'X-Organizer-Token': token,
          'Content-Type': 'application/json',
          'X-Idempotency-Key': `matrix-lock:${eventSlug}:${firstSlot}`
        },
        body: JSON.stringify({
          organizer_token: token,
          slot_start_utc_list: [firstSlot]
        })
      });
      const lockText = await lockResponse.text();
      if (lockResponse.ok) {
        return;
      }
      lastError = `${lockResponse.status}: ${lockText}`;
      if (lockResponse.status !== 429 || attempt === maxAttempts) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 200));
    }
    throw new Error(`Failed to finalize event: ${lastError}`);
  }, { eventSlug: slug, token: organizerToken });
}

function expectedPaintVoteTypeLabel(locale: LocaleCode): string {
  if (locale === 'en') {
    return 'Paint vote type';
  }
  if (locale === 'uk') {
    return 'Оберіть тип голосу';
  }
  return TRANSLATIONS_BY_LOCALE[locale as TranslatedLocale]['Paint vote type'] || 'Paint vote type';
}

function expectedFinalAnswerLabel(locale: LocaleCode): string {
  if (locale === 'en') {
    return 'Final answer';
  }
  if (locale === 'uk') {
    return 'Остаточна відповідь';
  }
  return TRANSLATIONS_BY_LOCALE[locale as TranslatedLocale]['Final answer'] || 'Final answer';
}

test.describe('Device x locale x state UI matrix @matrix @uiux', () => {
  test('captures create + organizer + locked participant states across locales', async ({ browser }, testInfo) => {
    test.setTimeout(240_000);
    const api = new MockApiServer({ nowMs: FIXED_NOW });
    const session = await createSession(browser, testInfo, api);

    try {
      for (const locale of MATRIX_LOCALES) {
        await setLocale(session.page, locale);
        const createForm = session.page.getByTestId('create-event-form');
        await expect(createForm).toBeVisible();
        await expect(session.page.getByTestId('create-details-main')).toBeVisible();
        await ensureNoTransportError(session.page, `${testInfo.project.name}/${locale}/create`);
        await ensureNoHorizontalOverflow(session.page, `${testInfo.project.name}/${locale}/create`);
        await shot(session.page, testInfo, locale, 'create');

        const seeded = await seedEvent(session.page, `${testInfo.project.name}-${locale}-state-matrix`);
        await setOrganizerAuth(session.page, seeded.slug, seeded.organizerToken);

        await session.page.goto(`/e/${seeded.slug}`, { waitUntil: 'domcontentloaded' });
        await expect(session.page.getByTestId('availability-grid-surface')).toBeVisible();
        await expect(
          session.page.getByText(new RegExp(`^${escapeRegex(expectedPaintVoteTypeLabel(locale))}$`))
        ).toBeVisible();
        await ensureNoTransportError(session.page, `${testInfo.project.name}/${locale}/organizer-open`);
        await ensureNoHorizontalOverflow(session.page, `${testInfo.project.name}/${locale}/organizer-open`);
        await shot(session.page, testInfo, locale, 'organizer-open');

        await finalizeWithFirstSlot(session.page, seeded.slug, seeded.organizerToken);
        await session.page.goto(`/e/${seeded.slug}`, { waitUntil: 'domcontentloaded' });
        await expect(session.page.getByTestId('final-answer-card')).toBeVisible();
        await expect(
          session.page.getByText(new RegExp(`^${escapeRegex(expectedFinalAnswerLabel(locale))}$`))
        ).toBeVisible();
        await ensureNoTransportError(session.page, `${testInfo.project.name}/${locale}/organizer-locked`);
        await ensureNoHorizontalOverflow(session.page, `${testInfo.project.name}/${locale}/organizer-locked`);
        await shot(session.page, testInfo, locale, 'organizer-locked');

        await clearOrganizerAuth(session.page, seeded.slug);
        await session.page.goto(`/e/${seeded.slug}`, { waitUntil: 'domcontentloaded' });
        await expect(session.page.getByTestId('final-answer-card')).toBeVisible();
        await ensureNoTransportError(session.page, `${testInfo.project.name}/${locale}/participant-locked`);
        await ensureNoHorizontalOverflow(session.page, `${testInfo.project.name}/${locale}/participant-locked`);
        await shot(session.page, testInfo, locale, 'participant-locked');
      }
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
