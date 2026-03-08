import { mkdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { chromium, devices } from 'playwright';

const WEB_BASE = process.env.UIUX_WEB_BASE || 'http://localhost:5173';
const API_BASE = process.env.UIUX_API_BASE || 'http://localhost:8080';
const stamp = new Date().toISOString().slice(0, 10);
const OUT_DIR = resolve(process.cwd(), 'uiux-catalog', `${stamp}-device-locale-matrix`);
const locales = ['en', 'uk', 'zh-Hans', 'es', 'hi', 'fr', 'de', 'pt-BR', 'pl'];

const profiles = [
  {
    id: 'desktop',
    contextOptions: {
      viewport: { width: 1440, height: 1900 },
      locale: 'en-US',
      colorScheme: 'light'
    }
  },
  {
    id: 'mobile',
    contextOptions: {
      ...devices['iPhone 14'],
      locale: 'en-US',
      colorScheme: 'light'
    }
  },
  {
    id: 'tablet',
    contextOptions: {
      ...devices['iPad Pro 11'],
      locale: 'en-US',
      colorScheme: 'light'
    }
  }
];

function hasTransportError(text) {
  return text.includes('Failed to fetch') || text.includes('Load failed');
}

async function assertNoTransportError(page, label) {
  const bodyText = await page.evaluate(() => document.body?.innerText || '');
  if (hasTransportError(bodyText)) {
    throw new Error(`Transport error frame detected for ${label}`);
  }
}

async function api(path, init = {}) {
  const maxAttempts = 6;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers || {})
      }
    });
    const text = await res.text();
    if (res.ok) {
      if (!text) {
        return {};
      }
      return JSON.parse(text);
    }
    if (res.status === 429 && attempt < maxAttempts) {
      await new Promise((resolveRetry) => setTimeout(resolveRetry, 300 * attempt));
      continue;
    }
    throw new Error(`${res.status} ${path} :: ${text}`);
  }
  throw new Error(`Failed request after retries: ${path}`);
}

async function seedEvent(title) {
  return api('/api/events', {
    method: 'POST',
    body: JSON.stringify({
      title,
      event_type: 'one_time',
      event_timezone: 'UTC',
      slot_duration_minutes: 30,
      proposed_slots: [
        { date: '2026-03-10', time: '09:00' },
        { date: '2026-03-10', time: '09:30' },
        { date: '2026-03-11', time: '09:00' }
      ]
    })
  });
}

async function setLocalePrefs(page, locale) {
  await page.goto(`${WEB_BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate((loc) => {
    localStorage.setItem('when2plan_locale', loc);
    localStorage.setItem('when2plan_theme', 'light');
  }, locale);
}

async function setOrganizerAuth(page, slug, organizerToken) {
  await page.goto(`${WEB_BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(({ eventSlug, token }) => {
    const key = `commontime:org:${eventSlug}`;
    localStorage.setItem(key, token);
    const cookieKey = `ct_${encodeURIComponent(key)}`;
    document.cookie = `${cookieKey}=${encodeURIComponent(token)}; Max-Age=${3650 * 24 * 60 * 60}; Path=/; SameSite=Lax`;
  }, { eventSlug: slug, token: organizerToken });
}

async function clearOrganizerAuth(page, slug) {
  await page.evaluate((eventSlug) => {
    const key = `commontime:org:${eventSlug}`;
    localStorage.removeItem(key);
    const cookieKey = `ct_${encodeURIComponent(key)}`;
    document.cookie = `${cookieKey}=; Max-Age=0; Path=/; SameSite=Lax`;
  }, slug);
}

async function gotoStable(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(250);
}

async function gotoStableHealthy(page, url, label, maxAttempts = 4) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    await gotoStable(page, url);
    try {
      await assertNoTransportError(page, label);
      return;
    } catch (error) {
      if (attempt >= maxAttempts) {
        throw error;
      }
      await page.waitForTimeout(250 * attempt);
    }
  }
}

async function capturePage(page, targetPath) {
  await assertNoTransportError(page, targetPath);
  const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
  await page.screenshot({ path: targetPath, fullPage: true });
  return overflow;
}

async function main() {
  if (!existsSync(resolve(process.cwd(), 'node_modules'))) {
    throw new Error('Run npm ci in frontend first. node_modules is missing.');
  }

  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const report = [];

  try {
    for (const profile of profiles) {
      const context = await browser.newContext(profile.contextOptions);
      const page = await context.newPage();

      for (const locale of locales) {
        const rowBase = { device: profile.id, locale };
        try {
          await setLocalePrefs(page, locale);
          await gotoStableHealthy(page, `${WEB_BASE}/`, `${profile.id}/${locale}/create`);
          const createPath = join(OUT_DIR, `${profile.id}-${locale}-create.png`);
          const createOverflow = await capturePage(page, createPath);
          report.push({ ...rowBase, state: 'create', overflow: createOverflow, file: createPath, error: null });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          report.push({ ...rowBase, state: 'create', overflow: null, file: null, error: message });
          continue;
        }

        let slug = '';
        let organizerToken = '';
        try {
          const seeded = await seedEvent(`${profile.id}-${locale}-${Date.now()}`);
          slug = String(seeded.slug || '');
          organizerToken = String(seeded.organizer_token || '');
          if (!slug || !organizerToken) {
            throw new Error('Invalid seed payload');
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          report.push({ ...rowBase, state: 'seed', overflow: null, file: null, error: message });
          continue;
        }

        try {
          await setOrganizerAuth(page, slug, organizerToken);
          await gotoStableHealthy(page, `${WEB_BASE}/e/${slug}`, `${profile.id}/${locale}/organizer`);
          const organizerPath = join(OUT_DIR, `${profile.id}-${locale}-organizer.png`);
          const organizerOverflow = await capturePage(page, organizerPath);
          report.push({ ...rowBase, state: 'organizer', overflow: organizerOverflow, file: organizerPath, error: null });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          report.push({ ...rowBase, state: 'organizer', overflow: null, file: null, error: message });
        }

        try {
          await clearOrganizerAuth(page, slug);
          await gotoStableHealthy(page, `${WEB_BASE}/e/${slug}`, `${profile.id}/${locale}/voter-prejoin`);
          const voterPath = join(OUT_DIR, `${profile.id}-${locale}-voter-prejoin.png`);
          const voterOverflow = await capturePage(page, voterPath);
          report.push({ ...rowBase, state: 'voter-prejoin', overflow: voterOverflow, file: voterPath, error: null });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          report.push({ ...rowBase, state: 'voter-prejoin', overflow: null, file: null, error: message });
        }
      }

      await context.close();
    }
  } finally {
    await browser.close();
  }

  await writeFile(join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  const failures = report.filter((row) => row.error);
  if (failures.length > 0) {
    const sample = failures.slice(0, 8).map((row) => `${row.device}/${row.locale}/${row.state}: ${row.error}`).join('\n');
    throw new Error(`Device+locale matrix has ${failures.length} failed states\n${sample}`);
  }
  console.log(`Device+locale matrix generated: ${OUT_DIR}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
