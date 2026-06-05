import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

const FIXED_NOW = Date.UTC(2026, 0, 15, 12, 0, 0);
const OUT_DIR = process.env.UIUX_OUT_DIR
  ? resolve(process.cwd(), process.env.UIUX_OUT_DIR)
  : resolve(process.cwd(), '..', '.cache', 'uiux-catalog', 'latest');

type Session = {
  context: BrowserContext;
  page: Page;
};

async function createSession(browser: Browser, api: MockApiServer, timezoneId: string): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId
  });
  await context.addInitScript((fixedNow) => {
    try {
      window.localStorage.setItem('when2plan_locale', 'en');
    } catch {
      // Ignore localStorage write issues in test context.
    }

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
  }, FIXED_NOW);
  await api.install(context);
  const page = await context.newPage();
  return { context, page };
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
  });
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  await page.waitForLoadState('networkidle');
}

async function shot(page: Page, fileName: string): Promise<void> {
  await stabilize(page);
  await page.screenshot({
    path: join(OUT_DIR, fileName),
    fullPage: true
  });
}

async function chooseTimezoneOption(page: Page, query: string, optionSecondary: string): Promise<void> {
  await page.getByPlaceholder('Search city, country, or timezone').fill(query);
  await page.getByText(optionSecondary).locator('xpath=ancestor::button[1]').click();
}

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.evaluate((nextTheme) => {
    window.localStorage.setItem('when2plan_theme', nextTheme);
  }, theme);
  await page.reload();
}

async function createEventFromCreatePage(page: Page, title: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  const toAvailability = page.getByRole('button', { name: 'Continue to availability' });
  if (await toAvailability.isVisible().catch(() => false)) {
    await toAvailability.click();
  }
  const addBlock = page.getByRole('button', { name: 'Add block' });
  if (await addBlock.isVisible().catch(() => false)) {
    await addBlock.click();
    const toShare = page.getByRole('button', { name: 'Continue to share' });
    if (await toShare.isVisible().catch(() => false)) {
      await toShare.click();
    }
  } else {
    await page.locator('button[title^="Start slot"]').first().click();
  }
  await page.getByRole('button', { name: 'Create event' }).click();
  const readyHeading = page.getByRole('heading', { name: 'Event ready' });
  if (await readyHeading.isVisible().catch(() => false)) {
    await expect(readyHeading).toBeVisible({ timeout: 10000 });
  } else {
    await expect(page.getByText('Share the link with participants, then open the event to watch responses live.')).toBeVisible({ timeout: 10000 });
  }
  await page.getByRole('link', { name: /^Open$/ }).first().click();
  return page.url();
}

async function firstAvailabilitySlot(page: Page) {
  const gridSlot = page.locator('[data-testid="availability-grid-surface"] button[aria-label]').first();
  if (await gridSlot.isVisible().catch(() => false)) {
    return gridSlot;
  }
  const titledSlot = page.locator('button[title*="available"]').first();
  if (await titledSlot.isVisible().catch(() => false)) {
    return titledSlot;
  }
  throw new Error('No availability slot button found');
}

async function enterFinalizeMode(page: Page): Promise<void> {
  const finalizeButton = page.getByRole('button', { name: /Close voting and lock selected times|Close voting without final time/ });
  if (await finalizeButton.isVisible().catch(() => false)) {
    return;
  }
  await page.getByRole('button', { name: /Close voting|Cancel close/i }).first().click();
  await expect(finalizeButton.first()).toBeVisible({ timeout: 10_000 });
}

test.describe('UIUX catalog capture', () => {
  test('captures organizer, participant, timezone, and edge-case views', async ({ browser }) => {
    test.setTimeout(180_000);
    await mkdir(OUT_DIR, { recursive: true });
    const api = new MockApiServer({ nowMs: FIXED_NOW });
    const organizer = await createSession(browser, api, 'UTC');
    const participantToronto = await createSession(browser, api, 'America/Toronto');
    const participantTokyo = await createSession(browser, api, 'Asia/Tokyo');

    try {
      await organizer.page.goto('/');
      await shot(organizer.page, '01-create-recurring-default.png');

      await organizer.page.getByRole('button', { name: 'One-time', exact: true }).click();
      await shot(organizer.page, '02-create-one-time-single-day.png');
      const dateGrid = organizer.page.locator('[role="grid"][aria-label="Date picker"]');
      await dateGrid.getByRole('gridcell', { name: '16' }).click();
      await dateGrid.getByRole('gridcell', { name: '17' }).click();
      await shot(organizer.page, '03-create-one-time-many-days.png');

      await organizer.page.getByRole('button', { name: 'Advanced settings' }).click();
      await organizer.page.getByTestId('advanced-timezone-group').getByRole('button').click();
      await shot(organizer.page, '04-create-timezone-picker-open.png');
      await chooseTimezoneOption(organizer.page, 'tokyo', 'Tokyo, Japan');
      await shot(organizer.page, '05-create-timezone-selected-tokyo.png');

      await setTheme(organizer.page, 'dark');
      await shot(organizer.page, '06-create-dark-theme.png');
      await setTheme(organizer.page, 'light');
      await organizer.page.getByRole('button', { name: 'Recurring', exact: true }).click();

      await organizer.page.goto('/about');
      await shot(organizer.page, '07-about-page.png');
      await organizer.page.goto('/alternatives/when2meet');
      await shot(organizer.page, '08-seo-alternative-when2meet.png');
      await organizer.page.goto('/guides/timezone');
      await shot(organizer.page, '09-seo-guide-timezone.png');

      const openEventUrl = await createEventFromCreatePage(organizer.page, 'Catalog recurring event');
      await expect(organizer.page.getByTestId('organizer-share-panel')).toBeVisible();
      await shot(organizer.page, '10-organizer-open-recurring.png');

      await participantToronto.page.goto(openEventUrl);
      await shot(participantToronto.page, '14-participant-prejoin-toronto.png');
      await expect(await firstAvailabilitySlot(participantToronto.page)).toBeDisabled();
      await expect(participantToronto.page.getByText('Enter your name first, then tap times on the grid.')).toBeVisible();
      await shot(participantToronto.page, '15-participant-name-required-error.png');

      const joinSection = participantToronto.page.locator('section').filter({ hasText: 'Your name:' }).first();
      await joinSection.getByRole('button', { name: 'Change timezone' }).click();
      await joinSection.locator('button[aria-haspopup="dialog"]').first().click();
      await chooseTimezoneOption(participantToronto.page, 'berlin', 'Europe/Berlin · UTC+01:00');
      await shot(participantToronto.page, '16-participant-timezone-changed.png');

      await participantToronto.page.getByPlaceholder('Your name').fill('Alex');
      await (await firstAvailabilitySlot(participantToronto.page)).click();
      await expect(participantToronto.page.getByText('Your vote saved')).toBeVisible();
      await shot(participantToronto.page, '17-participant-post-vote.png');

      await participantTokyo.page.goto(openEventUrl);
      await participantTokyo.page.getByPlaceholder('Your name').fill('Yuki');
      await (await firstAvailabilitySlot(participantTokyo.page)).click();
      await expect(participantTokyo.page.getByText('Your vote saved')).toBeVisible();
      await shot(participantTokyo.page, '18-participant-post-vote-tokyo-timezone.png');

      await organizer.page.goto(openEventUrl);
      const lockSummary = organizer.page.locator('summary', { hasText: /lock final time|Event status/i }).first();
      if (await lockSummary.isVisible().catch(() => false)) {
        await lockSummary.click();
      }
      await enterFinalizeMode(organizer.page);
      await shot(organizer.page, '11-organizer-lock-panel.png');
      const finalSlotCheckbox = organizer.page.locator('input[type="checkbox"]').first();
      if (await finalSlotCheckbox.isVisible().catch(() => false)) {
        await finalSlotCheckbox.check();
      }
      await organizer.page.getByRole('button', { name: /Close voting and lock selected times|Close voting without final time/ }).click();
      await expect
        .poll(
          async () =>
            (await organizer.page.getByText('Final times locked').first().isVisible().catch(() => false)) ||
            (await organizer.page.getByText('Time selected').first().isVisible().catch(() => false)) ||
            (await organizer.page.getByText('Event finalized').first().isVisible().catch(() => false)),
          { timeout: 10_000 }
        )
        .toBe(true);
      await shot(organizer.page, '12-organizer-locked-with-slot.png');

      const openEventNoSlotUrl = await createEventFromCreatePage(organizer.page, 'Catalog no-slot finalize');
      const lockSummaryNoSlot = organizer.page.locator('summary', { hasText: /lock final time|Event status/i }).first();
      if (await lockSummaryNoSlot.isVisible().catch(() => false)) {
        await lockSummaryNoSlot.click();
      }
      await enterFinalizeMode(organizer.page);
      await organizer.page.getByRole('button', { name: /Close voting and lock selected times|Close voting without final time/ }).click();
      await expect
        .poll(
          async () =>
            (await organizer.page.getByText('Event finalized').first().isVisible().catch(() => false)) ||
            (await organizer.page.getByText('Final times locked').first().isVisible().catch(() => false)) ||
            (await organizer.page.getByText('Time selected').first().isVisible().catch(() => false)),
          { timeout: 10_000 }
        )
        .toBe(true);
      await shot(organizer.page, '13-organizer-locked-no-slot.png');

      await organizer.page.goto('/e/not-found-slug');
      await expect(organizer.page.getByRole('heading', { name: 'Event not found' })).toBeVisible();
      await shot(organizer.page, '19-edge-event-not-found.png');

      await organizer.page.goto('/');
      await organizer.page.evaluate(() => {
        const slug = 'missing-org-event';
        const organizerKey = `commontime:org:${slug}`;
        const organizerEventsKey = 'commontime:org:events';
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
        localStorage.setItem(organizerKey, 'org-token');
        localStorage.setItem(organizerEventsKey, JSON.stringify(organizerEvents));
      });
      await organizer.page.goto('/e/missing-org-event');
      await expect(organizer.page.getByRole('heading', { name: /Event unavailable|Event not found/ })).toBeVisible();
      await shot(organizer.page, '20-edge-event-unavailable.png');

      await organizer.page.goto('/');
      const groupCreate = await organizer.page.evaluate(async () => {
        const response = await fetch('/api/groups', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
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
        return response.json();
      });
      const groupSlug = String(groupCreate?.group?.slug || '');
      await organizer.page.goto(`/g/${groupSlug}`);
      await shot(organizer.page, '21-group-home.png');
      await organizer.page.getByPlaceholder('Catalog planning group weekly sync').fill('Catalog weekly sync');
      await organizer.page.getByRole('button', { name: 'Create from group defaults' }).click();
      await expect(organizer.page.getByText('Created from group: Catalog planning group')).toBeVisible();
      await shot(organizer.page, '22-group-create-from-defaults.png');
      await organizer.page.getByRole('button', { name: 'Recurring only' }).click();
      await shot(organizer.page, '23-group-history-recurring-filter.png');

      await organizer.page.goto(openEventNoSlotUrl);
      await shot(organizer.page, '24-organizer-no-slot-event-reference.png');
    } finally {
      await participantTokyo.context.close().catch(() => undefined);
      await participantToronto.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });
});
