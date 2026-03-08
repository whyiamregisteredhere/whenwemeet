import { mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { chromium, devices } from 'playwright';

const WEB_BASE = process.env.UIUX_WEB_BASE || 'http://localhost:5173';
const API_BASE = process.env.UIUX_API_BASE || 'http://localhost:8080';
const stamp = new Date().toISOString().slice(0, 10);
const OUT_DIR = resolve(process.cwd(), 'uiux-catalog', `${stamp}-full-catalog`);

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

async function lockEvent(slug, organizerToken, slotStartUTCList = []) {
  return api(`/api/events/${slug}/lock`, {
    method: 'POST',
    body: JSON.stringify({
      organizer_token: organizerToken,
      slot_start_utc_list: slotStartUTCList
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

async function firstGridSlotButton(page) {
  const buttons = page.locator('button[aria-label]');
  const count = await buttons.count();
  for (let i = 0; i < count; i += 1) {
    const label = (await buttons.nth(i).getAttribute('aria-label')) || '';
    if (/\d{2}:\d{2}/.test(label)) {
      return buttons.nth(i);
    }
  }
  throw new Error('No grid slot button found');
}

async function applyTheme(page, themeName) {
  const target = page.getByRole('button', { name: themeName, exact: true }).first();
  if (await target.isVisible().catch(() => false)) {
    await target.click();
    await page.waitForTimeout(120);
  }
}

async function captureCreateThemeMatrix(page) {
  await page.goto(`${WEB_BASE}/`, { waitUntil: 'networkidle' });

  await page.getByRole('button', { name: 'Simple', exact: true }).click();
  await shot(page, '01-create-simple-auto-desktop.png');

  await applyTheme(page, 'Light');
  await shot(page, '02-create-simple-light-desktop.png');

  await applyTheme(page, 'Dark');
  await shot(page, '03-create-simple-dark-desktop.png');

  await applyTheme(page, 'Auto');
  await page.getByRole('button', { name: 'Advanced', exact: true }).click();
  await shot(page, '04-create-advanced-auto-desktop.png');
  await applyTheme(page, 'Light');
  await shot(page, '05-create-advanced-light-desktop.png');
  await applyTheme(page, 'Dark');
  await shot(page, '06-create-advanced-dark-desktop.png');
  await applyTheme(page, 'Auto');
  await page.getByRole('button', { name: 'One-time', exact: true }).click();
  await shot(page, '07-create-one-time-single-day-desktop.png');

  const dateInput = page.locator('input[type="date"]');
  await dateInput.fill('2026-03-06');
  await page.getByRole('button', { name: 'Add day' }).click();
  await dateInput.fill('2026-03-07');
  await page.getByRole('button', { name: 'Add day' }).click();
  await shot(page, '08-create-one-time-many-days-desktop.png');

  await page.getByRole('button', { name: 'Event timezone' }).click();
  await shot(page, '09-create-timezone-picker-open-desktop.png');
  await page.getByPlaceholder('Search city, country, or timezone').fill('berlin');
  await page.getByText('Berlin, Germany').locator('xpath=ancestor::button[1]').click();
  await shot(page, '10-create-timezone-berlin-selected-desktop.png');
}

async function captureCreateMobile(context) {
  const page = await context.newPage();
  await setPrefs(page, { theme: 'system' });
  await page.goto(`${WEB_BASE}/`, { waitUntil: 'networkidle' });
  await shot(page, '12-create-mobile-initial-simple.png');

  await page.getByRole('button', { name: 'Continue to availability' }).click();
  await shot(page, '13-create-mobile-availability-simple.png');

  const switchAdvancedMode = page.getByRole('button', { name: 'Switch to advanced mode' });
  if (await switchAdvancedMode.isVisible().catch(() => false)) {
    await switchAdvancedMode.click();
  } else {
    await page.getByRole('button', { name: 'Advanced', exact: true }).click();
  }
  await shot(page, '14-create-mobile-availability-advanced.png');

  const continueToShare = page.getByRole('button', { name: 'Continue to share' });
  if (await continueToShare.isVisible().catch(() => false)) {
    await continueToShare.click();
    await shot(page, '15-create-mobile-share-step.png');
  } else {
    const shareStepButton = page.getByRole('button', { name: 'Share', exact: true }).first();
    if (await shareStepButton.isVisible().catch(() => false)) {
      await shareStepButton.click();
      await shot(page, '15-create-mobile-share-step.png');
    } else {
      await shot(page, '15-create-mobile-post-advanced.png');
    }
  }
  await page.close();
}

async function captureOrganizerAndParticipant(page, data) {
  const { recurring, oneTimeSingle, lockedWithSlot, lockedNoSlot } = data;

  await setPrefs(page, { theme: 'system' });
  await setOrganizerAuth(page, recurring.slug, recurring.organizer_token);
  await gotoStableHealthy(page, `${WEB_BASE}/e/${recurring.slug}`, 'organizer-open');
  await shot(page, '16-organizer-open-auto-desktop.png');

  const organizerToolsSummary = page.locator('summary', { hasText: /Organizer panel|Advanced organizer tools/i }).first();
  if (await organizerToolsSummary.isVisible().catch(() => false)) {
    await organizerToolsSummary.click();
    await shot(page, '17-organizer-simple-collapsed-tools-desktop.png');
    await organizerToolsSummary.click();
  } else {
    await shot(page, '17-organizer-simple-collapsed-tools-desktop.png');
  }
  const closeVotingButton = page.getByRole('button', { name: 'Close voting' });
  if (await closeVotingButton.isVisible().catch(() => false)) {
    await closeVotingButton.click();
    await shot(page, '18-organizer-advanced-finalize-mode-desktop.png');
    const cancelCloseButton = page.getByRole('button', { name: 'Cancel close' });
    if (await cancelCloseButton.isVisible().catch(() => false)) {
      await cancelCloseButton.click();
    }
  } else {
    await shot(page, '18-organizer-advanced-finalize-mode-desktop.png');
  }

  await applyTheme(page, 'Light');
  await shot(page, '19-organizer-open-light-desktop.png');
  await applyTheme(page, 'Dark');
  await shot(page, '20-organizer-open-dark-desktop.png');

  await setPrefs(page, { theme: 'system' });
  await setParticipantAuth(page, recurring.slug, recurring.alex.participant.id, recurring.alex.edit_token);
  await gotoStableHealthy(page, `${WEB_BASE}/e/${recurring.slug}`, 'participant-post-vote');
  await shot(page, '21-participant-post-vote-auto-desktop.png');

  const cannotMakeButton = page.getByRole('button', { name: /can.?t make/i }).first();
  if (await cannotMakeButton.isVisible().catch(() => false)) {
    await cannotMakeButton.click();
  } else {
    const ifNeededButton = page.getByRole('button', { name: /if needed/i }).first();
    if (await ifNeededButton.isVisible().catch(() => false)) {
      await ifNeededButton.click();
    }
  }
  const slotButton = await firstGridSlotButton(page);
  await slotButton.click();
  await page.waitForTimeout(400);
  await shot(page, '22-participant-cant-make-auto-desktop.png');

  await applyTheme(page, 'Light');
  await shot(page, '23-participant-cant-make-light-desktop.png');
  await applyTheme(page, 'Dark');
  await shot(page, '24-participant-cant-make-dark-desktop.png');

  await setPrefs(page, { theme: 'system' });
  await clearAuth(page, recurring.slug);
  await gotoStableHealthy(page, `${WEB_BASE}/e/${recurring.slug}`, 'participant-prejoin');
  await shot(page, '25-participant-prejoin-desktop.png');
  const prejoinSlot = await firstGridSlotButton(page);
  await prejoinSlot.click();
  await page.waitForSelector('text=Name is required before selecting a time.', { timeout: 10000 });
  await shot(page, '26-participant-name-required-error-desktop.png');

  await setParticipantAuth(page, recurring.slug, recurring.yuki.participant.id, recurring.yuki.edit_token);
  await gotoStableHealthy(page, `${WEB_BASE}/e/${recurring.slug}`, 'participant-timezone');
  await shot(page, '27-participant-tokyo-timezone-desktop.png');

  await setOrganizerAuth(page, oneTimeSingle.slug, oneTimeSingle.organizer_token);
  await gotoStableHealthy(page, `${WEB_BASE}/e/${oneTimeSingle.slug}`, 'organizer-one-time-single');
  await shot(page, '28-organizer-one-time-single-day-desktop.png');

  await setOrganizerAuth(page, lockedWithSlot.slug, lockedWithSlot.organizer_token);
  await gotoStableHealthy(page, `${WEB_BASE}/e/${lockedWithSlot.slug}`, 'organizer-locked-with-slot');
  await shot(page, '29-organizer-locked-with-slot-desktop.png');

  await setOrganizerAuth(page, lockedNoSlot.slug, lockedNoSlot.organizer_token);
  await gotoStableHealthy(page, `${WEB_BASE}/e/${lockedNoSlot.slug}`, 'organizer-locked-no-slot');
  await shot(page, '30-organizer-locked-no-slot-desktop.png');
}

async function captureMobileEvent(context, data) {
  const { recurring } = data;
  const page = await context.newPage();
  await setPrefs(page, { theme: 'system' });
  await setParticipantAuth(page, recurring.slug, recurring.alex.participant.id, recurring.alex.edit_token);
  await gotoStableHealthy(page, `${WEB_BASE}/e/${recurring.slug}`, 'mobile-participant');
  await shot(page, '31-participant-mobile-post-vote.png');

  await page.getByRole('button', { name: "Can't make" }).click();
  const slotButton = await firstGridSlotButton(page);
  await slotButton.click();
  await page.waitForTimeout(400);
  await shot(page, '32-participant-mobile-cant-make.png');

  await setOrganizerAuth(page, recurring.slug, recurring.organizer_token);
  await gotoStableHealthy(page, `${WEB_BASE}/e/${recurring.slug}`, 'mobile-organizer');
  await shot(page, '33-organizer-mobile-open.png');
  await page.close();
}

async function captureEdgeAndSeo(page, data) {
  const { recurring } = data;

  await setPrefs(page, { theme: 'light' });
  await gotoStableHealthy(page, `${WEB_BASE}/e/not-found-slug-xyz`, 'edge-not-found');
  await shot(page, '34-edge-event-not-found.png');

  await page.goto(`${WEB_BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    const slug = 'missing-org-event';
    const organizerKey = `commontime:org:${slug}`;
    const organizerEventsKey = 'commontime:org:events';
    const organizerToken = 'org-token-missing';
    const organizerEvents = [
      {
        slug,
        title: 'Missing event',
        eventType: 'one_time',
        shareUrl: `${window.location.origin}/e/${slug}`,
        createdAt: new Date(0).toISOString(),
        updatedAt: new Date(0).toISOString()
      }
    ];
    localStorage.setItem(organizerKey, organizerToken);
    localStorage.setItem(organizerEventsKey, JSON.stringify(organizerEvents));
    const cookieKey = `ct_${encodeURIComponent(organizerKey)}`;
    document.cookie = `${cookieKey}=${encodeURIComponent(organizerToken)}; Max-Age=${3650 * 24 * 60 * 60}; Path=/; SameSite=Lax`;
  });
  await gotoStableHealthy(page, `${WEB_BASE}/e/missing-org-event`, 'edge-unavailable');
  await shot(page, '35-edge-event-unavailable.png');

  await setPrefs(page, { theme: 'light' });
  await page.goto(`${WEB_BASE}/about`, { waitUntil: 'networkidle' });
  await shot(page, '36-about-light.png');
  await applyTheme(page, 'Dark');
  await shot(page, '37-about-dark.png');

  await setPrefs(page, { theme: 'light' });
  await page.goto(`${WEB_BASE}/alternatives/when2meet`, { waitUntil: 'networkidle' });
  await shot(page, '38-seo-alternative-when2meet.png');
  await page.goto(`${WEB_BASE}/alternatives/doodle`, { waitUntil: 'networkidle' });
  await shot(page, '39-seo-alternative-doodle.png');
  await page.goto(`${WEB_BASE}/guides/timezone`, { waitUntil: 'networkidle' });
  await shot(page, '40-seo-guide-timezone.png');
  await page.goto(`${WEB_BASE}/guides/availability-poll`, { waitUntil: 'networkidle' });
  await shot(page, '41-seo-guide-availability.png');

  await setOrganizerAuth(page, recurring.slug, recurring.organizer_token);
  await gotoStableHealthy(page, `${WEB_BASE}/e/${recurring.slug}`, 'organizer-share-sheet');
  await page.getByRole('button', { name: 'Share event' }).click();
  await shot(page, '42-organizer-share-sheet-open.png');
}

async function captureGroups(page, data) {
  const { group } = data;
  await setPrefs(page, { theme: 'light', template: 'classic' });
  await page.goto(`${WEB_BASE}/g/${group.slug}`, { waitUntil: 'networkidle' });
  await shot(page, '43-group-home-empty.png');

  await page.goto(`${WEB_BASE}/g/${group.slug}`, { waitUntil: 'networkidle' });
  await page.getByPlaceholder('Catalog planning group weekly sync').fill('Catalog weekly sync');
  await page.getByRole('button', { name: 'Create from group defaults' }).click();
  await page.waitForSelector('text=Created from group: Catalog planning group', { timeout: 10000 });
  await shot(page, '44-group-home-with-history.png');

  await page.getByRole('button', { name: 'Recurring only' }).click();
  await shot(page, '45-group-history-recurring-filter.png');
}

async function seedData() {
  const recurring = await createRecurringEvent({
    title: 'Catalog recurring event',
    timezone: 'UTC',
    slots: [
      { weekday: 2, time: '08:00' },
      { weekday: 2, time: '08:15' },
      { weekday: 2, time: '08:30' },
      { weekday: 4, time: '08:00' },
      { weekday: 4, time: '08:15' },
      { weekday: 4, time: '08:30' },
      { weekday: 5, time: '08:00' },
      { weekday: 6, time: '08:00' }
    ]
  });

  const recurringView = await api(`/api/events/${recurring.slug}`, {});
  const recurringSlots = recurringView.event_slots.map((slot) => slot.slot_start_utc).sort();

  const alex = await createParticipant(recurring.slug, 'Alex', 'America/Toronto');
  const yuki = await createParticipant(recurring.slug, 'Yuki', 'Asia/Tokyo');

  await putAvailability(
    recurring.slug,
    alex.participant.id,
    alex.edit_token,
    'America/Toronto',
    [recurringSlots[0], recurringSlots[1], recurringSlots[3]],
    [recurringSlots[2]]
  );
  await putAvailability(
    recurring.slug,
    yuki.participant.id,
    yuki.edit_token,
    'Asia/Tokyo',
    [recurringSlots[1], recurringSlots[4]],
    [recurringSlots[0]]
  );

  const oneTimeSingle = await createOneTimeEvent({
    title: 'Catalog one-time single day',
    timezone: 'UTC',
    timesByDate: {
      '2026-03-04': ['09:00', '09:30', '10:00']
    }
  });

  const oneTimeMany = await createOneTimeEvent({
    title: 'Catalog one-time many days',
    timezone: 'UTC',
    timesByDate: {
      '2026-03-04': ['09:00', '09:30'],
      '2026-03-05': ['10:00', '10:30'],
      '2026-03-06': ['11:00', '11:30']
    }
  });

  const lockedWithSlot = await createOneTimeEvent({
    title: 'Catalog locked with slot',
    timezone: 'UTC',
    timesByDate: {
      '2026-03-08': ['09:00', '09:30']
    }
  });
  const lockedWithSlotView = await api(`/api/events/${lockedWithSlot.slug}`);
  const lockStart = lockedWithSlotView.event_slots[0]?.slot_start_utc;
  if (lockStart) {
    await lockEvent(lockedWithSlot.slug, lockedWithSlot.organizer_token, [lockStart]);
  }

  const lockedNoSlot = await createOneTimeEvent({
    title: 'Catalog locked no-slot',
    timezone: 'UTC',
    timesByDate: {
      '2026-03-09': ['09:00', '09:30']
    }
  });
  await lockEvent(lockedNoSlot.slug, lockedNoSlot.organizer_token, []);

  const group = await api('/api/groups', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Catalog planning group',
      description: 'Group defaults for recurring planning loops.',
      default_event_type: 'recurring',
      event_timezone: 'UTC',
      slot_duration_minutes: 30,
      proposed_slots: [
        { weekday: 2, time: '18:00' },
        { weekday: 4, time: '18:00' }
      ]
    })
  });

  return {
    recurring: {
      ...recurring,
      alex,
      yuki
    },
    oneTimeSingle,
    oneTimeMany,
    lockedWithSlot,
    lockedNoSlot,
    group: group.group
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
    await setPrefs(page, { theme: 'system' });

    await captureCreateThemeMatrix(page);
    await captureOrganizerAndParticipant(page, seeded);
    await captureEdgeAndSeo(page, seeded);
    await captureGroups(page, seeded);

    await setOrganizerAuth(page, seeded.oneTimeMany.slug, seeded.oneTimeMany.organizer_token);
    await gotoStable(page, `${WEB_BASE}/e/${seeded.oneTimeMany.slug}`);
    await shot(page, '46-organizer-one-time-many-days-desktop.png');

    await captureCreateMobile(mobile);
    await captureMobileEvent(mobile, seeded);

    console.log(`Catalog generated: ${OUT_DIR}`);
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
