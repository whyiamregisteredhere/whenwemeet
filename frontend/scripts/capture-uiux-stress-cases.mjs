import { mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { chromium, devices } from 'playwright';

const WEB_BASE = process.env.UIUX_WEB_BASE || 'http://localhost:5173';
const API_BASE = process.env.UIUX_API_BASE || 'http://localhost:8080';
const stamp = new Date().toISOString().slice(0, 10);
const OUT_DIR = resolve(process.cwd(), 'uiux-catalog', `${stamp}-stress-cases`);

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

function buildDenseRecurringSlots() {
  const slots = [];
  for (let weekday = 1; weekday <= 5; weekday += 1) {
    for (let hour = 8; hour <= 20; hour += 1) {
      for (const minute of ['00', '30']) {
        slots.push({ weekday, time: `${String(hour).padStart(2, '0')}:${minute}` });
      }
    }
  }
  return slots;
}

function buildOneTimeMultiDaySlots() {
  const start = new Date('2026-03-10T00:00:00Z');
  const days = {};
  for (let i = 0; i < 10; i += 1) {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + i);
    const dateKey = date.toISOString().slice(0, 10);
    days[dateKey] = ['08:00', '08:30', '17:00', '17:30'];
  }
  return days;
}

async function createRecurringEvent({ title, timezone, slots }) {
  return api('/api/events', {
    method: 'POST',
    body: JSON.stringify({
      title,
      event_type: 'recurring',
      event_timezone: timezone,
      slot_duration_minutes: 30,
      proposed_slots: slots
    })
  });
}

async function createOneTimeEvent({ title, timezone, timesByDate }) {
  const proposed_slots = [];
  for (const [date, times] of Object.entries(timesByDate)) {
    for (const time of times) {
      proposed_slots.push({ date, time });
    }
  }
  return api('/api/events', {
    method: 'POST',
    body: JSON.stringify({
      title,
      event_type: 'one_time',
      event_timezone: timezone,
      slot_duration_minutes: 30,
      proposed_slots
    })
  });
}

async function createParticipant(slug, name, timezone) {
  return api(`/api/events/${slug}/participants`, {
    method: 'POST',
    body: JSON.stringify({ name, timezone, anonymous: false })
  });
}

async function putAvailability(slug, participantId, editToken, timezone, slotStartUTC, cannotMakeUTC = []) {
  return api(`/api/events/${slug}/participants/${participantId}/availability`, {
    method: 'PUT',
    body: JSON.stringify({
      timezone,
      edit_token: editToken,
      slot_start_utc: slotStartUTC,
      if_needed_slot_start_utc: [],
      cannot_make_slot_start_utc: cannotMakeUTC
    })
  });
}

async function setPrefs(page, { theme = 'system', locale = 'en' } = {}) {
  await page.goto(`${WEB_BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(({ theme, locale }) => {
    localStorage.setItem('when2plan_theme', theme);
    localStorage.setItem('when2plan_locale', locale);
  }, { theme, locale });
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

async function stabilize(page) {
  await page.addStyleTag({
    content: `
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
        caret-color: transparent !important;
      }
    `
  });
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active && typeof active.blur === 'function') {
      active.blur();
    }
  });
  await page.waitForTimeout(200);
}

async function shot(page, name) {
  await stabilize(page);
  await assertNoTransportError(page, name);
  await page.screenshot({ path: join(OUT_DIR, name), fullPage: true });
}

async function setOrganizerAuth(page, slug, organizerToken) {
  await page.goto(`${WEB_BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(({ slug, organizerToken }) => {
    const key = `commontime:org:${slug}`;
    localStorage.setItem(key, organizerToken);
    const cookieKey = `ct_${encodeURIComponent(key)}`;
    document.cookie = `${cookieKey}=${encodeURIComponent(organizerToken)}; Max-Age=${3650 * 24 * 60 * 60}; Path=/; SameSite=Lax`;
  }, { slug, organizerToken });
}

async function setParticipantAuth(page, slug, participantId, editToken) {
  await page.goto(`${WEB_BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(({ slug, participantId, editToken }) => {
    const key = `commontime:participant:${slug}`;
    const payload = JSON.stringify({ participantId, editToken });
    localStorage.setItem(key, payload);
    const cookieKey = `ct_${encodeURIComponent(key)}`;
    document.cookie = `${cookieKey}=${encodeURIComponent(payload)}; Max-Age=${30 * 24 * 60 * 60}; Path=/; SameSite=Lax`;
  }, { slug, participantId, editToken });
}

async function clearAuth(page, slug) {
  await page.goto(`${WEB_BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(({ slug }) => {
    const orgKey = `commontime:org:${slug}`;
    const participantKey = `commontime:participant:${slug}`;
    localStorage.removeItem(orgKey);
    localStorage.removeItem(participantKey);
    document.cookie = `ct_${encodeURIComponent(orgKey)}=; Max-Age=0; Path=/; SameSite=Lax`;
    document.cookie = `ct_${encodeURIComponent(participantKey)}=; Max-Age=0; Path=/; SameSite=Lax`;
  }, { slug });
}

async function applyTheme(page, themeName) {
  const target = page.getByRole('button', { name: themeName, exact: true }).first();
  if (await target.isVisible().catch(() => false)) {
    await target.click();
    await page.waitForTimeout(120);
  }
}

async function firstGridSlotButton(page) {
  const buttons = page.locator('button[aria-label]');
  const count = await buttons.count();
  for (let i = 0; i < count; i += 1) {
    const label = (await buttons.nth(i).getAttribute('aria-label')) || '';
    if (/\b\d{1,2}:\d{2}\b/.test(label)) {
      return buttons.nth(i);
    }
  }
  throw new Error('No grid slot button found');
}

async function captureCreateStress(page) {
  await setPrefs(page, { theme: 'system' });
  await page.goto(`${WEB_BASE}/`, { waitUntil: 'networkidle' });

  const longTitle = 'Cross-functional international growth sync with design, product, engineering, GTM and investor update stakeholders for Q3 planning and launch readiness';

  await page.getByRole('button', { name: 'Advanced', exact: true }).click();
  await page.getByLabel('Title').fill(longTitle);
  await shot(page, '01-stress-create-long-title-advanced-auto-desktop.png');
  await applyTheme(page, 'Dark');
  await shot(page, '02-stress-create-long-title-advanced-dark-desktop.png');

  await applyTheme(page, 'Light');
  await shot(page, '03-stress-create-long-title-advanced-light-desktop.png');

  await applyTheme(page, 'Auto');
  await page.getByRole('button', { name: 'One-time', exact: true }).click();

  const dateInput = page.locator('input[type="date"]');
  for (const day of ['2026-03-11', '2026-03-12', '2026-03-13', '2026-03-14', '2026-03-15']) {
    await dateInput.fill(day);
    const addDayButton = page.getByRole('button', { name: 'Add day' });
    if (await addDayButton.isVisible().catch(() => false)) {
      await addDayButton.click();
    }
  }
  await shot(page, '04-stress-create-one-time-many-days-desktop.png');
}

async function captureEventStress(page, data) {
  const { recurringDense, recurringEmpty, recurringOverfull, oneTimeManyDays } = data;

  await setPrefs(page, { theme: 'system' });
  await setOrganizerAuth(page, recurringEmpty.slug, recurringEmpty.organizer_token);
  await gotoStableHealthy(page, `${WEB_BASE}/e/${recurringEmpty.slug}`, 'stress-organizer-empty');
  await shot(page, '05-stress-organizer-empty-recurring-desktop.png');

  await setOrganizerAuth(page, recurringDense.slug, recurringDense.organizer_token);
  await gotoStableHealthy(page, `${WEB_BASE}/e/${recurringDense.slug}`, 'stress-organizer-dense');
  await shot(page, '06-stress-organizer-dense-recurring-desktop.png');

  await setParticipantAuth(
    page,
    recurringDense.slug,
    recurringDense.kiritimati.participant.id,
    recurringDense.kiritimati.edit_token
  );
  await gotoStableHealthy(page, `${WEB_BASE}/e/${recurringDense.slug}`, 'stress-participant-kiritimati');
  await shot(page, '07-stress-participant-extreme-timezone-kiritimati-desktop.png');

  await setParticipantAuth(
    page,
    recurringDense.slug,
    recurringDense.honolulu.participant.id,
    recurringDense.honolulu.edit_token
  );
  await gotoStableHealthy(page, `${WEB_BASE}/e/${recurringDense.slug}`, 'stress-participant-honolulu');
  await shot(page, '08-stress-participant-extreme-timezone-honolulu-desktop.png');

  await setOrganizerAuth(page, recurringOverfull.slug, recurringOverfull.organizer_token);
  await gotoStableHealthy(page, `${WEB_BASE}/e/${recurringOverfull.slug}`, 'stress-organizer-overfull');
  await shot(page, '09-stress-organizer-overfull-heatmap-desktop.png');

  const shareButton = page.getByRole('button', { name: 'Share event' }).first();
  if (await shareButton.isVisible().catch(() => false)) {
    await shareButton.click();
    await shot(page, '10-stress-organizer-overfull-share-sheet-desktop.png');
  } else {
    await shot(page, '10-stress-organizer-overfull-share-fallback-desktop.png');
  }

  await applyTheme(page, 'Dark');
  await shot(page, '11-stress-organizer-overfull-dark-desktop.png');

  await setOrganizerAuth(page, oneTimeManyDays.slug, oneTimeManyDays.organizer_token);
  await gotoStableHealthy(page, `${WEB_BASE}/e/${oneTimeManyDays.slug}`, 'stress-organizer-one-time-10-days');
  await shot(page, '12-stress-organizer-one-time-10-days-desktop.png');

  await gotoStableHealthy(page, `${WEB_BASE}/s/${oneTimeManyDays.slug}`, 'stress-share-one-time-many-days');
  await shot(page, '13-stress-share-page-one-time-many-days.png');
}

async function captureMobileStress(context, data) {
  const { recurringOverfull, recurringDense } = data;
  const page = await context.newPage();

  await setPrefs(page, { theme: 'system' });
  await setParticipantAuth(
    page,
    recurringOverfull.slug,
    recurringOverfull.mobile.participant.id,
    recurringOverfull.mobile.edit_token
  );
  await gotoStableHealthy(page, `${WEB_BASE}/e/${recurringOverfull.slug}`, 'stress-mobile-overfull');
  await shot(page, '14-stress-mobile-overfull-participant.png');

  await clearAuth(page, recurringDense.slug);
  await gotoStableHealthy(page, `${WEB_BASE}/e/${recurringDense.slug}`, 'stress-mobile-prejoin');
  try {
    const slotButton = await firstGridSlotButton(page);
    await slotButton.click();
    await page.waitForSelector('text=Name is required before selecting a time.', { timeout: 10000 });
    await shot(page, '15-stress-mobile-name-required-edge.png');
  } catch {
    await shot(page, '15-stress-mobile-prejoin-fallback.png');
  }

  await page.close();
}

async function captureEdgeStress(page, data) {
  const { recurringDense } = data;

  await setPrefs(page, { theme: 'light' });
  await gotoStableHealthy(page, `${WEB_BASE}/e/not-found-stress-slug`, 'stress-edge-not-found');
  await shot(page, '16-stress-edge-not-found.png');

  await page.goto(`${WEB_BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    const slug = 'missing-stress-organizer';
    const organizerKey = `commontime:org:${slug}`;
    const organizerEventsKey = 'commontime:org:events';
    const organizerToken = 'org-token-missing-stress';
    localStorage.setItem(organizerKey, organizerToken);
    localStorage.setItem(
      organizerEventsKey,
      JSON.stringify([
        {
          slug,
          title: 'Missing stress event',
          eventType: 'recurring',
          shareUrl: `${window.location.origin}/e/${slug}`,
          createdAt: new Date(0).toISOString(),
          updatedAt: new Date(0).toISOString()
        }
      ])
    );
    const cookieKey = `ct_${encodeURIComponent(organizerKey)}`;
    document.cookie = `${cookieKey}=${encodeURIComponent(organizerToken)}; Max-Age=${3650 * 24 * 60 * 60}; Path=/; SameSite=Lax`;
  });
  await gotoStableHealthy(page, `${WEB_BASE}/e/missing-stress-organizer`, 'stress-edge-unavailable');
  await shot(page, '17-stress-edge-organizer-unavailable.png');

  await gotoStableHealthy(page, `${WEB_BASE}/s/${recurringDense.slug}`, 'stress-share-recurring-dense');
  await shot(page, '18-stress-share-page-recurring-dense.png');
}

async function seedData() {
  const recurringDense = await createRecurringEvent({
    title: 'Global availability map for distributed team collaboration, customer calls, and release war room planning',
    timezone: 'UTC',
    slots: buildDenseRecurringSlots()
  });

  const recurringEmpty = await createRecurringEvent({
    title: 'Empty recurring stress case (no responses)',
    timezone: 'UTC',
    slots: buildDenseRecurringSlots().slice(0, 18)
  });

  const recurringOverfull = await createRecurringEvent({
    title: 'Overfull recurring stress case',
    timezone: 'UTC',
    slots: buildDenseRecurringSlots().slice(0, 20)
  });

  const oneTimeManyDays = await createOneTimeEvent({
    title: 'One-time scheduling sprint across many days for external partner interviews and internal prep sessions',
    timezone: 'UTC',
    timesByDate: buildOneTimeMultiDaySlots()
  });

  const denseView = await api(`/api/events/${recurringDense.slug}`);
  const denseSlots = denseView.event_slots.map((slot) => slot.slot_start_utc).sort();

  const overfullView = await api(`/api/events/${recurringOverfull.slug}`);
  const overfullSlots = overfullView.event_slots.map((slot) => slot.slot_start_utc).sort();

  const kiritimati = await createParticipant(recurringDense.slug, 'Kiritimati User', 'Pacific/Kiritimati');
  await putAvailability(
    recurringDense.slug,
    kiritimati.participant.id,
    kiritimati.edit_token,
    'Pacific/Kiritimati',
    [denseSlots[0], denseSlots[1], denseSlots[2]],
    [denseSlots[3]]
  );

  const honolulu = await createParticipant(recurringDense.slug, 'Honolulu User', 'Pacific/Honolulu');
  await putAvailability(
    recurringDense.slug,
    honolulu.participant.id,
    honolulu.edit_token,
    'Pacific/Honolulu',
    [denseSlots[1], denseSlots[2], denseSlots[4]],
    [denseSlots[0]]
  );

  const timezonePool = [
    'America/Toronto',
    'America/Los_Angeles',
    'Europe/Berlin',
    'Asia/Tokyo',
    'Australia/Sydney',
    'UTC',
    'Europe/London',
    'America/Sao_Paulo'
  ];

  const participantSnapshots = [];
  for (let i = 1; i <= 18; i += 1) {
    const timezone = timezonePool[(i - 1) % timezonePool.length];
    const joined = await createParticipant(recurringOverfull.slug, `Stress User ${i}`, timezone);
    const primary = [overfullSlots[0], overfullSlots[1], overfullSlots[2], overfullSlots[3]].filter(Boolean);
    const cannot = i % 3 === 0 ? [overfullSlots[4]].filter(Boolean) : [];
    await putAvailability(
      recurringOverfull.slug,
      joined.participant.id,
      joined.edit_token,
      timezone,
      primary,
      cannot
    );
    await new Promise((resolveTick) => setTimeout(resolveTick, 80));
    participantSnapshots.push(joined);
  }

  return {
    recurringDense: {
      ...recurringDense,
      kiritimati,
      honolulu
    },
    recurringEmpty,
    recurringOverfull: {
      ...recurringOverfull,
      mobile: participantSnapshots[0]
    },
    oneTimeManyDays
  };
}

async function main() {
  if (!existsSync(resolve(process.cwd(), 'node_modules'))) {
    throw new Error('Run npm ci in frontend first. node_modules is missing.');
  }
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });

  const seeded = await seedData();
  const browser = await chromium.launch({ headless: true });

  const desktop = await browser.newContext({
    viewport: { width: 1440, height: 1900 },
    locale: 'en-US',
    colorScheme: 'light'
  });

  const mobile = await browser.newContext({
    ...devices['iPhone 14'],
    locale: 'en-US',
    colorScheme: 'light'
  });

  try {
    const page = await desktop.newPage();
    await captureCreateStress(page);
    await captureEventStress(page, seeded);
    await captureEdgeStress(page, seeded);
    await captureMobileStress(mobile, seeded);
    console.log(`Stress catalog generated: ${OUT_DIR}`);
  } finally {
    await mobile.close();
    await desktop.close();
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
