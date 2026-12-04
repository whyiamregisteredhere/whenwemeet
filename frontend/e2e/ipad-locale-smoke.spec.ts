import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { expect, test, devices } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

const ALL_LOCALES = ['en', 'uk', 'zh-Hans', 'es', 'hi', 'fr', 'de', 'pt-BR', 'pl'] as const;
const OUT_DIR = process.env.UIUX_OUT_DIR
  ? resolve(process.cwd(), process.env.UIUX_OUT_DIR)
  : resolve(process.cwd(), '..', '.cache', 'uiux-catalog', 'ipad-locale-smoke');

// iPad viewport and touch, but keep the project's Chromium: the device preset would
// switch to WebKit, which the mocked E2E CI job does not install.
const { defaultBrowserType: _ipadBrowser, ...ipadPro11 } = devices['iPad Pro 11'];
test.use(ipadPro11);

async function applyLocale(page: Parameters<typeof test>[0]['page'], locale: (typeof ALL_LOCALES)[number]) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.evaluate((nextLocale) => {
    window.localStorage.setItem('when2plan_locale', nextLocale);
  }, locale);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', locale);
}

async function overflowPx(page: Parameters<typeof test>[0]['page']): Promise<number> {
  return page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
}

async function overflowDebug(page: Parameters<typeof test>[0]['page']): Promise<string> {
  return page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const offenders = Array.from(document.querySelectorAll<HTMLElement>('body *'))
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const over = Math.round((rect.right - viewport) * 10) / 10;
        return {
          over,
          tag: element.tagName.toLowerCase(),
          id: element.id || '',
          cls: (element.className || '').toString().split(/\s+/).filter(Boolean).slice(0, 3).join('.'),
          text: (element.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 48)
        };
      })
      .filter((item) => item.over > 1)
      .sort((a, b) => b.over - a.over)
      .slice(0, 4);
    return offenders.map((item) => `${item.tag}${item.id ? `#${item.id}` : ''}${item.cls ? `.${item.cls}` : ''} +${item.over}px "${item.text}"`).join(' || ');
  });
}

async function hasTransportErrorFrame(page: Parameters<typeof test>[0]['page']): Promise<boolean> {
  return page.evaluate(() => {
    const text = document.body?.innerText || '';
    return text.includes('Failed to fetch') || text.includes('Load failed');
  });
}

test.describe('iPad locale smoke', () => {
  test('captures iPad create/event views across all locales without overflow', async ({ page, context }) => {
    const api = new MockApiServer();
    await api.install(context);
    await mkdir(OUT_DIR, { recursive: true });

    await page.goto('/');
    await expect(page.getByTestId('create-event-form')).toBeVisible();

    const issues: string[] = [];
    for (const locale of ALL_LOCALES) {
      await applyLocale(page, locale);
      if (await hasTransportErrorFrame(page)) {
        issues.push(`create(${locale}) transport-error-frame visible`);
      }
      await page.screenshot({ path: join(OUT_DIR, `ipad-create-${locale}.png`), fullPage: true });
      const createOverflow = await overflowPx(page);
      if (createOverflow > 1) {
        issues.push(`create(${locale}) overflow ${createOverflow}px :: ${await overflowDebug(page)}`);
      }

      const seeded = await page.evaluate(async () => {
        const response = await fetch('/api/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: 'iPad locale smoke event',
            event_type: 'one_time',
            event_timezone: 'UTC',
            slot_duration_minutes: 30,
            proposed_slots: [
              { date: '2026-01-05', time: '09:00' },
              { date: '2026-01-05', time: '09:30' },
              { date: '2026-01-06', time: '09:00' }
            ]
          })
        });
        if (!response.ok) {
          throw new Error(`seed failed: ${response.status}`);
        }
        return response.json() as Promise<{ slug: string; organizer_token: string }>;
      });

      await page.evaluate(({ slug, organizerToken }) => {
        const key = `commontime:org:${slug}`;
        localStorage.setItem(key, organizerToken);
        document.cookie = `ct_${encodeURIComponent(key)}=${encodeURIComponent(organizerToken)}; Max-Age=${3650 * 24 * 60 * 60}; Path=/; SameSite=Lax`;
      }, { slug: seeded.slug, organizerToken: seeded.organizer_token });

      await page.goto(`/e/${seeded.slug}`);
      await expect(page.getByTestId('availability-grid-surface')).toBeVisible();
      if (await hasTransportErrorFrame(page)) {
        issues.push(`event(${locale}) transport-error-frame visible`);
      }
      await page.screenshot({ path: join(OUT_DIR, `ipad-organizer-${locale}.png`), fullPage: true });
      const eventOverflow = await overflowPx(page);
      if (eventOverflow > 1) {
        issues.push(`event(${locale}) overflow ${eventOverflow}px :: ${await overflowDebug(page)}`);
      }
      await page.goto('/');
    }

    expect(issues, issues.join(' | ')).toEqual([]);
  });
});
