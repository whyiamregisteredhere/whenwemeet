import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

const ALL_LOCALES = ['en', 'uk', 'zh-Hans', 'es', 'hi', 'fr', 'de', 'pt-BR', 'pl'] as const;

type Session = {
  context: BrowserContext;
  page: Page;
};

async function createSession(
  browser: Browser,
  api: MockApiServer,
  options?: { mobile?: boolean; timezoneId?: string }
): Promise<Session> {
  const context = await browser.newContext(
    options?.mobile
      ? {
          locale: 'en-US',
          timezoneId: options?.timezoneId || 'UTC',
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true
        }
      : {
          locale: 'en-US',
          timezoneId: options?.timezoneId || 'UTC'
        }
  );

  await context.addInitScript(() => {
    try {
      if (!window.localStorage.getItem('whenwemeet_locale')) {
        window.localStorage.setItem('whenwemeet_locale', 'en');
      }
    } catch {
      // ignore setup failures in test browser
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

async function applyLocale(page: Page, locale: (typeof ALL_LOCALES)[number]) {
  await page.evaluate((nextLocale) => {
    window.localStorage.setItem('whenwemeet_locale', nextLocale);
  }, locale);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
}

async function expectNoHorizontalOverflow(page: Page, message: string) {
  const overflowPx = await page.evaluate(() => {
    const root = document.documentElement;
    return Math.max(0, root.scrollWidth - root.clientWidth);
  });
  expect(overflowPx, `${message}: horizontal overflow ${overflowPx}px`).toBeLessThanOrEqual(1);
}

async function createSeedEvent(page: Page) {
  const created = await page.evaluate(async () => {
    const response = await fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'i18n stress event',
        event_type: 'one_time',
        event_timezone: 'UTC',
        slot_duration_minutes: 30,
        allow_if_needed: true,
        proposed_slots: [
          { date: '2026-01-05', time: '09:00' },
          { date: '2026-01-05', time: '09:30' },
          { date: '2026-01-06', time: '09:00' }
        ]
      })
    });
    if (!response.ok) {
      throw new Error(`Failed to seed event: ${response.status}`);
    }
    return response.json() as Promise<{ slug: string; organizer_token: string }>;
  });

  await page.evaluate(({ slug, organizerToken }) => {
    window.localStorage.setItem(`whenwemeet:org:${slug}`, organizerToken);
  }, { slug: created.slug, organizerToken: created.organizer_token });

  return created.slug;
}

test.describe('i18n language matrix + stress coverage @i18n @stress', () => {
  test('create page works across all locales without horizontal overflow (desktop)', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api);

    try {
      await session.page.goto('/');
      await expect(session.page.getByTestId('create-event-form')).toBeVisible();

      for (const locale of ALL_LOCALES) {
        await applyLocale(session.page, locale);
        await expect(session.page.getByTestId('create-event-form')).toBeVisible();
        await session.page.getByTestId('event-type-one-time-btn').click();
        await session.page.getByTestId('event-type-recurring-btn').click();
        await expectNoHorizontalOverflow(session.page, `create page (${locale}, desktop)`);
      }
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('create page stress holds for all locales on mobile viewport', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, { mobile: true });

    try {
      await session.page.goto('/');
      await expect(session.page.getByTestId('create-event-form')).toBeVisible();

      for (const locale of ALL_LOCALES) {
        await applyLocale(session.page, locale);
        await expect(session.page.getByTestId('create-event-form')).toBeVisible();
        await expectNoHorizontalOverflow(session.page, `create page (${locale}, mobile)`);
      }
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('organizer and participant event views stay functional across all locales', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api);
    const participant = await createSession(browser, api);

    try {
      await organizer.page.goto('/');
      const slug = await createSeedEvent(organizer.page);
      const eventPath = `/e/${slug}`;

      await organizer.page.goto(eventPath);
      await expect(organizer.page.getByTestId('availability-grid-surface')).toBeVisible();
      await expect(organizer.page.getByTestId('organizer-consensus-card')).toBeVisible();

      for (const locale of ALL_LOCALES) {
        await applyLocale(organizer.page, locale);
        await expect(organizer.page.getByTestId('availability-grid-surface')).toBeVisible();
        await expect(organizer.page.getByTestId('organizer-consensus-card')).toBeVisible();
        await expectNoHorizontalOverflow(organizer.page, `event organizer view (${locale})`);
      }

      await participant.page.goto(eventPath);
      await participant.page.getByPlaceholder('Your name').fill('Locale Voter');
      const voteRequests: string[] = [];
      participant.page.on('request', (request) => {
        if (request.method() === 'PUT' && /\/api\/events\/[^/]+\/participants\/[^/]+\/availability$/.test(new URL(request.url()).pathname)) {
          voteRequests.push(request.url());
        }
      });

      const firstSlot = participant.page.locator('[data-testid="availability-grid-surface"] [role="grid"] button[data-row][data-col]').first();
      await expect(firstSlot).toBeVisible();
      await firstSlot.click();
      await expect(firstSlot).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => voteRequests.length, { timeout: 5000 }).toBeGreaterThan(0);

      for (const locale of ALL_LOCALES) {
        await applyLocale(participant.page, locale);
        await expect(participant.page.getByTestId('availability-grid-surface')).toBeVisible();
        await expectNoHorizontalOverflow(participant.page, `event participant view (${locale})`);
      }
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });
});
