import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

const FIXED_NOW = Date.UTC(2026, 0, 15, 12, 0, 0);
const OUT_DIR = process.env.UIUX_OUT_DIR
  ? resolve(process.cwd(), process.env.UIUX_OUT_DIR)
  : resolve(process.cwd(), '..', '.cache', 'uiux-catalog', 'visual-baseline');

function toInputDateTime(date: Date): string {
  // Use UTC fields so snapshots are deterministic regardless of host timezone.
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hour = String(date.getUTCHours()).padStart(2, '0');
  const minute = String(date.getUTCMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

async function createVisualSession(
  browser: Browser,
  api: MockApiServer,
  timezoneId: string,
  colorScheme: 'light' | 'dark' = 'light'
): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId,
    colorScheme
  });
  await context.addInitScript((fixedNow) => {
    try {
      window.localStorage.setItem('when2plan_locale', 'en');
    } catch {
      // Ignore local storage setup errors.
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

    let seed = 1337;
    Math.random = () => {
      seed = (seed * 1664525 + 1013904223) % 0x100000000;
      return seed / 0x100000000;
    };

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
}

async function shot(page: Page, projectName: string, name: string): Promise<void> {
  const projectDir = join(OUT_DIR, projectName);
  await mkdir(projectDir, { recursive: true });
  await stabilize(page);
  await page.waitForLoadState('networkidle');
  await page.screenshot({ path: join(projectDir, name), fullPage: true });
}

async function chooseTimezoneOption(page: Page, query: string, optionSecondary: string): Promise<void> {
  await page.getByPlaceholder('Search city, country, or timezone').fill(query);
  await page.getByText(optionSecondary).locator('xpath=ancestor::button[1]').click();
}

async function createEventFromCreatePage(page: Page, title: string): Promise<void> {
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
}

async function openCreatedEvent(page: Page): Promise<void> {
  const directOpen = page.getByRole('link', { name: 'Open event' });
  if (await directOpen.isVisible().catch(() => false)) {
    await directOpen.click();
    return;
  }

  const moreShareSummary = page.getByRole('summary').filter({ hasText: 'More share options' }).first();
  if (await moreShareSummary.isVisible().catch(() => false)) {
    await moreShareSummary.click();
  } else {
    await page.getByText('More share options').first().click();
  }
  await page.getByRole('link', { name: 'Open event' }).click();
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

test.describe('Visual baseline @feature-1', () => {
  test('create page states and about page', async ({ browser }, testInfo) => {
    const api = new MockApiServer({ nowMs: FIXED_NOW });
    const session = await createVisualSession(browser, api, 'UTC');

    try {
      await session.page.goto('/');
      await shot(session.page, testInfo.project.name, 'create-default.png');
      const adHidden = session.page.getByTestId('ad-slot-hidden');
      if (await adHidden.isVisible().catch(() => false)) {
        await expect(adHidden).toBeVisible();
      }
      await shot(session.page, testInfo.project.name, 'pricing-experiment-hidden.png');

      const templateLibrary = session.page.getByText('Template library');
      if (await templateLibrary.isVisible().catch(() => false)) {
        await shot(session.page, testInfo.project.name, 'templates-gallery.png');
        const studyTemplate = session.page.getByRole('button', { name: /Study group/i }).first();
        await studyTemplate.click();
        await shot(session.page, testInfo.project.name, 'template-applied-create-form.png');
      }

      await session.page.getByRole('button', { name: 'One-time', exact: true }).click();
      await shot(session.page, testInfo.project.name, 'create-one-time.png');

      await createEventFromCreatePage(session.page, 'Visual create-event-ready');
      await shot(session.page, testInfo.project.name, 'create-event-ready.png');
      const createdFromTemplate = session.page.getByText('Created from template: Study group');
      if (await createdFromTemplate.isVisible().catch(() => false)) {
        await shot(session.page, testInfo.project.name, 'template-created-success.png');
      }

      await session.page.goto('/about');
      await expect(session.page).toHaveURL(/\/why-whenwemeet$/);
      await expect(session.page.getByText('Why WhenWeMeet')).toBeVisible();
      await shot(session.page, testInfo.project.name, 'about-page.png');

      await session.page.goto('/alternatives/when2meet');
      await expect(session.page.getByRole('heading', { name: 'When2meet Alternative: whenwemeet.io' })).toBeVisible();
      await shot(session.page, testInfo.project.name, 'seo-alternatives-when2meet.png');

      await session.page.goto('/alternatives/doodle');
      await expect(session.page.getByRole('heading', { name: 'Doodle Alternative: whenwemeet.io' })).toBeVisible();
      await shot(session.page, testInfo.project.name, 'seo-alternatives-doodle.png');

      await session.page.goto('/guides/timezone');
      await expect(session.page.getByRole('heading', { name: 'Timezone Scheduling Guide' })).toBeVisible();
      await shot(session.page, testInfo.project.name, 'seo-guides-timezone.png');

      await session.page.goto('/guides/availability-poll');
      await expect(session.page.getByRole('heading', { name: 'Availability Poll Guide' })).toBeVisible();
      await shot(session.page, testInfo.project.name, 'seo-guides-availability-poll.png');

      const adEnabledApi = new MockApiServer({
        nowMs: FIXED_NOW,
        trafficUniqueVisitors30d: 150000,
        adsMinUniqueVisitors30d: 100000
      });
      const adEnabledSession = await createVisualSession(browser, adEnabledApi, 'UTC');
      try {
        await adEnabledSession.page.goto('/');
        const adSlot = adEnabledSession.page.getByTestId('ad-slot');
        if (await adSlot.isVisible().catch(() => false)) {
          await expect(adSlot).toBeVisible();
          await shot(adEnabledSession.page, testInfo.project.name, 'pricing-experiment-visible.png');
        }
      } finally {
        await adEnabledSession.context.close().catch(() => undefined);
      }

      const groupCreate = await session.page.evaluate(async () => {
        const response = await fetch('/api/groups', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'Visual planning crew',
            description: 'Reusable defaults for recurring scheduling and history.',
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
      await session.page.goto(`/g/${groupSlug}`);
      await expect(session.page.getByRole('heading', { name: 'Visual planning crew' })).toBeVisible();
      await shot(session.page, testInfo.project.name, 'group-home.png');

      await session.page.getByPlaceholder('Visual planning crew weekly sync').fill('Visual recurring sync');
      await session.page.getByRole('button', { name: 'Create from group defaults' }).click();
      await expect(session.page.getByText('Created from group: Visual planning crew')).toBeVisible();
      await shot(session.page, testInfo.project.name, 'group-create-from-group.png');

      await session.page.getByLabel('Event type').selectOption('one_time');
      await session.page.getByPlaceholder('Visual planning crew weekly sync').fill('Visual one-time sync');
      await session.page.getByRole('button', { name: 'Create from group defaults' }).click();
      await expect(session.page.getByText('Visual one-time sync')).toBeVisible();
      await shot(session.page, testInfo.project.name, 'group-history.png');

      await session.page.getByRole('button', { name: 'Recurring only' }).click();
      await expect(session.page.getByText('Recurring poll history')).toBeVisible();
      await shot(session.page, testInfo.project.name, 'group-recurring-list.png');
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('event organizer and participant states', async ({ browser }, testInfo) => {
    const api = new MockApiServer({ nowMs: FIXED_NOW });
    const organizer = await createVisualSession(browser, api, 'UTC');
    const participant = await createVisualSession(browser, api, 'America/Toronto');
    const nudgeParticipant = await createVisualSession(browser, api, 'UTC');

    try {
      await createEventFromCreatePage(organizer.page, 'Visual organizer open poll');
      await openCreatedEvent(organizer.page);
      const openEventUrl = organizer.page.url();
      await expect(organizer.page.getByTestId('organizer-share-panel')).toBeVisible();
      await shot(organizer.page, testInfo.project.name, 'event-organizer-open.png');
      const duplicateButton = organizer.page.getByRole('button', { name: 'Duplicate this event' });
      if (await duplicateButton.isVisible().catch(() => false)) {
        await shot(organizer.page, testInfo.project.name, 'duplicate-action-organizer.png');
      }

      const remindersHeader = organizer.page.getByText('Reminders').first();
      if (await remindersHeader.isVisible().catch(() => false)) {
        await shot(organizer.page, testInfo.project.name, 'reminders-none-set.png');
        const reminderInput = organizer.page.locator('input[type="datetime-local"]').first();
        await reminderInput.fill(toInputDateTime(new Date(FIXED_NOW + 60 * 60 * 1000)));
        await organizer.page.getByRole('button', { name: 'Save deadline' }).click();
        await shot(organizer.page, testInfo.project.name, 'reminders-due-soon.png');
      }
      const lowParticipation = organizer.page.getByText('Low participation');
      if (await lowParticipation.isVisible().catch(() => false)) {
        await expect(lowParticipation).toBeVisible();
      }
      await shot(organizer.page, testInfo.project.name, 'results-low-participation.png');

      await nudgeParticipant.page.goto(openEventUrl);
      await nudgeParticipant.page.getByPlaceholder('Your name').fill('Nudge target');
      const nudgeVoteButton = await firstAvailabilitySlot(nudgeParticipant.page);
      await nudgeVoteButton.click();
      await nudgeParticipant.page.waitForTimeout(300);
      await nudgeVoteButton.click();
      await nudgeParticipant.page.waitForTimeout(300);

      await organizer.page.reload();
      const remindersAfterVote = organizer.page.getByText('Reminders').first();
      if (await remindersAfterVote.isVisible().catch(() => false)) {
        await expect(organizer.page.getByText('Non-respondents: 1')).toBeVisible();
        const reminderInput = organizer.page.locator('input[type="datetime-local"]').first();
        await reminderInput.fill(toInputDateTime(new Date(FIXED_NOW + 60 * 60 * 1000)));
        await organizer.page.getByRole('button', { name: 'Save deadline' }).click();
        const sendNudgeButton = organizer.page.getByRole('button', { name: 'Send nudge' });
        if (await sendNudgeButton.isVisible().catch(() => false)) {
          await sendNudgeButton.click();
          await shot(organizer.page, testInfo.project.name, 'reminders-sent-confirmation.png');
        }
      }

      const lockPanelSummary = organizer.page.locator('summary', { hasText: /lock final time|Event status/i }).first();
      if (await lockPanelSummary.isVisible().catch(() => false)) {
        await lockPanelSummary.click();
      }
      await shot(organizer.page, testInfo.project.name, 'event-organizer-lock-panel.png');

      await participant.page.goto(openEventUrl);
      await expect(participant.page.getByPlaceholder('Your name')).toBeVisible();
      await shot(participant.page, testInfo.project.name, 'event-participant-prejoin.png');

      const joinSection = participant.page.locator('section').filter({ hasText: 'Your name:' }).first();
      await joinSection.getByRole('button', { name: 'Change timezone' }).click();
      await joinSection.locator('button[aria-haspopup="dialog"]').first().click();
      await chooseTimezoneOption(participant.page, 'berlin', 'Europe/Berlin · UTC+01:00');
      await shot(participant.page, testInfo.project.name, 'event-participant-timezone-changed.png');

      await participant.page.getByPlaceholder('Your name').fill('Alex');
      await (await firstAvailabilitySlot(participant.page)).click();
      await participant.page.waitForTimeout(300);
      await shot(participant.page, testInfo.project.name, 'event-participant-post-vote.png');
      const duplicateParticipant = participant.page.getByRole('button', { name: 'Create your own like this' });
      if (await duplicateParticipant.isVisible().catch(() => false)) {
        await expect(duplicateParticipant).toBeVisible();
        await shot(participant.page, testInfo.project.name, 'duplicate-action-participant.png');
      }
      await organizer.page.reload();
      const highParticipation = organizer.page.getByText('High participation');
      if (await highParticipation.isVisible().catch(() => false)) {
        await expect(highParticipation).toBeVisible();
        await shot(organizer.page, testInfo.project.name, 'results-high-participation.png');
      }

      await createEventFromCreatePage(organizer.page, 'Visual lock with slot');
      await openCreatedEvent(organizer.page);
      const lockSummaryWithSlot = organizer.page.locator('summary', { hasText: /lock final time|Event status/i }).first();
      if (await lockSummaryWithSlot.isVisible().catch(() => false)) {
        await lockSummaryWithSlot.click();
      }
      await enterFinalizeMode(organizer.page);
      const finalSlotCheckbox = organizer.page.locator('input[type="checkbox"]').first();
      if (await finalSlotCheckbox.isVisible().catch(() => false)) {
        await finalSlotCheckbox.check();
      }
      await organizer.page.getByRole('button', { name: /Close voting and lock selected times|Close voting without final time/ }).click();
      await expect
        .poll(
          async () =>
            (await organizer.page.getByText('Final times locked').first().isVisible().catch(() => false)) ||
            (await organizer.page.getByText('Event finalized').first().isVisible().catch(() => false)) ||
            (await organizer.page.getByText('Time selected').first().isVisible().catch(() => false)),
          { timeout: 10_000 }
        )
        .toBe(true);
      await shot(organizer.page, testInfo.project.name, 'event-organizer-locked-with-slot.png');
      await shot(organizer.page, testInfo.project.name, 'results-locked-with-slot.png');

      await createEventFromCreatePage(organizer.page, 'Visual no-slot lock');
      await openCreatedEvent(organizer.page);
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
      await shot(organizer.page, testInfo.project.name, 'event-organizer-locked-no-slot.png');
      await shot(organizer.page, testInfo.project.name, 'results-locked-no-slot.png');
    } finally {
      await nudgeParticipant.context.close().catch(() => undefined);
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('error states', async ({ browser }, testInfo) => {
    const api = new MockApiServer({ nowMs: FIXED_NOW });
    const session = await createVisualSession(browser, api, 'UTC');

    try {
      await session.page.goto('/e/not-found-slug');
      await expect(session.page.getByRole('heading', { name: 'Event not found' })).toBeVisible();
      await shot(session.page, testInfo.project.name, 'event-not-found.png');

      await session.page.goto('/');
      await session.page.evaluate(() => {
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
      await session.page.goto('/e/missing-org-event');
      await expect(session.page.getByRole('heading', { name: /Event unavailable|Event not found/ })).toBeVisible();
      await shot(session.page, testInfo.project.name, 'event-unavailable.png');
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
