import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

async function createSession(browser: Browser, api: MockApiServer, timezoneId = 'UTC'): Promise<Session> {
  const context = await browser.newContext({ locale: 'en-US', timezoneId });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('when2plan_locale', 'en');
    } catch {
      // ignore localStorage setup failures in test setup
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

async function setOrganizerAuth(page: Page, slug: string, organizerToken: string): Promise<void> {
  await page.goto('/');
  await page.evaluate(({ eventSlug, token }) => {
    const key = `commontime:org:${eventSlug}`;
    localStorage.setItem(key, token);
    const cookieKey = `ct_${encodeURIComponent(key)}`;
    document.cookie = `${cookieKey}=${encodeURIComponent(token)}; Max-Age=${3650 * 24 * 60 * 60}; Path=/; SameSite=Lax`;
  }, { eventSlug: slug, token: organizerToken });
}

async function createEvent(page: Page, title: string) {
  const payload = await page.evaluate(async ({ eventTitle }) => {
    const res = await fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: eventTitle,
        event_type: 'recurring',
        event_timezone: 'UTC',
        allow_if_needed: true,
        slot_duration_minutes: 30,
        proposed_slots: [
          { weekday: 1, time: '08:30' },
          { weekday: 2, time: '08:30' },
          { weekday: 4, time: '08:30' }
        ]
      })
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, body: text };
  }, { eventTitle: title });
  expect(payload.ok).toBeTruthy();
  const created = JSON.parse(payload.body || '{}');
  return {
    slug: String(created.slug || ''),
    organizerToken: String(created.organizer_token || '')
  };
}

async function assertNoLegacyTemplateSelector(page: Page): Promise<void> {
  await expect(page.getByText('Layout template', { exact: true })).toHaveCount(0);
  for (const label of ['Classic', 'Compact', 'Booking', 'Board']) {
    await expect(page.getByRole('button', { name: label, exact: true })).toHaveCount(0);
  }
}

test.describe('Legacy UI template selector removal', () => {
  test('create/organizer/participant pages do not render layout template selector @controls', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api);

    try {
      await session.page.goto('/');
      await assertNoLegacyTemplateSelector(session.page);
      await expect(session.page.locator('html')).not.toHaveAttribute('data-ui-template', /.+/);

      const created = await createEvent(session.page, 'Template selector removal check');
      await setOrganizerAuth(session.page, created.slug, created.organizerToken);

      await session.page.goto(`/e/${created.slug}`);
      await assertNoLegacyTemplateSelector(session.page);

      await session.page.goto(`/e/${created.slug}`);
      await session.page.evaluate((slug) => {
        const orgKey = `commontime:org:${slug}`;
        const cookieKey = `ct_${encodeURIComponent(orgKey)}`;
        localStorage.removeItem(orgKey);
        document.cookie = `${cookieKey}=; Max-Age=0; Path=/; SameSite=Lax`;
      }, created.slug);
      await session.page.reload({ waitUntil: 'networkidle' });
      await assertNoLegacyTemplateSelector(session.page);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
