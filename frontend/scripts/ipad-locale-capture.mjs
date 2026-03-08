import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, devices } from 'playwright';

const WEB_BASE = process.env.UIUX_WEB_BASE || 'http://localhost:5173';
const API_BASE = process.env.UIUX_API_BASE || 'http://localhost:8080';
const stamp = new Date().toISOString().slice(0, 10);
const OUT_DIR = resolve(process.cwd(), 'uiux-catalog', `${stamp}-ipad-locales`);
const locales = ['en', 'uk', 'zh-Hans', 'es', 'hi', 'fr', 'de', 'pt-BR', 'pl'];

function hasTransportError(text) {
  return text.includes('Failed to fetch') || text.includes('Load failed');
}

async function assertNoTransportError(page, label) {
  const bodyText = await page.evaluate(() => document.body?.innerText || '');
  if (hasTransportError(bodyText)) {
    throw new Error(`Transport error frame detected for ${label}`);
  }
}

async function clearAuthArtifacts(page) {
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('commontime:org:') || key.startsWith('commontime:participant:')) {
        localStorage.removeItem(key);
      }
    }
    for (const chunk of document.cookie.split(';')) {
      const trimmed = chunk.trim();
      if (!trimmed) {
        continue;
      }
      const [name] = trimmed.split('=');
      if (name && name.startsWith('ct_')) {
        document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax`;
      }
    }
  });
}

async function gotoStable(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(300);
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
      await page.waitForTimeout(300 * attempt);
    }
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

async function main() {
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    ...devices['iPad Pro 11'],
    locale: 'en-US',
    colorScheme: 'light'
  });
  const page = await context.newPage();
  const report = [];

  for (const locale of locales) {
    await page.goto(`${WEB_BASE}/`, { waitUntil: 'domcontentloaded' });
    await clearAuthArtifacts(page);
    await page.evaluate((loc) => {
      localStorage.setItem('when2plan_locale', loc);
      localStorage.setItem('when2plan_theme', 'light');
    }, locale);
    await gotoStableHealthy(page, `${WEB_BASE}/`, `ipad/${locale}/create`);

    const createOverflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
    await page.screenshot({ path: join(OUT_DIR, `ipad-create-${locale}.png`), fullPage: true });

    const seedTitle = `iPad locale ${Date.now()}`;
    let seed;
    try {
      seed = await api('/api/events', {
        method: 'POST',
        body: JSON.stringify({
          title: seedTitle,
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
    } catch (error) {
      const seedError = error instanceof Error ? error.message : String(error);
      report.push({ locale, createOverflow, organizerOverflow: null, seedError });
      continue;
    }

    const { slug, organizer_token: organizerToken } = seed;
    await page.evaluate(({ slug, organizerToken }) => {
      const key = `commontime:org:${slug}`;
      localStorage.setItem(key, organizerToken);
      const cookieKey = `ct_${encodeURIComponent(key)}`;
      document.cookie = `${cookieKey}=${encodeURIComponent(organizerToken)}; Max-Age=${3650 * 24 * 60 * 60}; Path=/; SameSite=Lax`;
    }, { slug, organizerToken });

    try {
      await gotoStableHealthy(page, `${WEB_BASE}/e/${slug}`, `ipad/${locale}/organizer`);
      const organizerOverflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth));
      await page.screenshot({ path: join(OUT_DIR, `ipad-organizer-${locale}.png`), fullPage: true });
      report.push({ locale, createOverflow, organizerOverflow, seedError: null });
    } catch (error) {
      const organizerCaptureError = error instanceof Error ? error.message : String(error);
      report.push({ locale, createOverflow, organizerOverflow: null, seedError: null, organizerCaptureError });
    }
    await clearAuthArtifacts(page);
  }

  await writeFile(join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2));
  const failures = report.filter((item) => item.seedError || item.organizerCaptureError);
  if (failures.length > 0) {
    const sample = failures
      .slice(0, 8)
      .map((item) => `locale=${item.locale}, seedError=${item.seedError || 'none'}, organizerCaptureError=${item.organizerCaptureError || 'none'}`)
      .join('\n');
    throw new Error(`iPad locale capture has ${failures.length} failures\n${sample}`);
  }
  await context.close();
  await browser.close();
  console.log(`iPad capture generated: ${OUT_DIR}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
