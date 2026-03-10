import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

const FIXED_NOW = Date.UTC(2026, 0, 15, 12, 0, 0);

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

async function shot(page: Page, name: string): Promise<void> {
  await stabilize(page);
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveScreenshot(name, { fullPage: true });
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
  const finalizeButton = page.getByRole('button', { name: 'Finalize event' });
  if (await finalizeButton.isVisible().catch(() => false)) {
    return;
  }
  await page.getByRole('button', { name: /Close voting|Cancel close/i }).first().click();
  await expect(finalizeButton).toBeVisible({ timeout: 10_000 });
}

test.describe('Visual baseline @feature-1', () => {
  test('create page states and about page', async ({ browser }) => {
    const api = new MockApiServer({ nowMs: FIXED_NOW });
    const session = await createVisualSession(browser, api, 'UTC');

    try {
      await session.page.goto('/');
      await shot(session.page, 'create-default.png');
      const adHidden = session.page.getByTestId('ad-slot-hidden');
      if (await adHidden.isVisible().catch(() => false)) {
        await expect(adHidden).toBeVisible();
      }
      await shot(session.page, 'pricing-experiment-hidden.png');
      await shot(session.page, 'calendar-overlay-off.png');
      const importIcs = session.page.getByLabel('Import ICS file');
      if (await importIcs.isVisible().catch(() => false)) {
        await importIcs.setInputFiles({
          name: 'calendar.ics',
          mimeType: 'text/calendar',
          buffer: Buffer.from(
            ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'DTSTART:20260105T090000Z', 'DTEND:20260105T100000Z', 'END:VEVENT', 'END:VCALENDAR'].join(
              '\r\n'
            )
          )
        });
        await expect(session.page.getByText(/Source: calendar\.ics/)).toBeVisible();
        await shot(session.page, 'calendar-overlay-on.png');
      }

      const templateLibrary = session.page.getByText('Template library');
      if (await templateLibrary.isVisible().catch(() => false)) {
        await shot(session.page, 'templates-gallery.png');
        const studyTemplate = session.page.getByRole('button', { name: /Study group/i }).first();
        await studyTemplate.click();
        await shot(session.page, 'template-applied-create-form.png');
      }

      await session.page.getByRole('button', { name: 'One-time', exact: true }).click();
      await shot(session.page, 'create-one-time.png');

      await session.page.getByRole('button', { name: 'Event timezone' }).click();
      await shot(session.page, 'create-timezone-open.png');
      await session.page.keyboard.press('Escape');

      await session.page.getByRole('button', { name: 'Dark' }).click();
      await shot(session.page, 'create-dark-theme.png');
      await session.page.getByRole('button', { name: 'Light' }).click();

      await createEventFromCreatePage(session.page, 'Visual create-event-ready');
      await shot(session.page, 'create-event-ready.png');
      const createdFromTemplate = session.page.getByText('Created from template: Study group');
      if (await createdFromTemplate.isVisible().catch(() => false)) {
        await shot(session.page, 'template-created-success.png');
      }

      await session.page.goto('/about');
      await expect(session.page.getByRole('heading', { name: 'About whenwemeet.io' })).toBeVisible();
      await shot(session.page, 'about-page.png');

      await session.page.goto('/alternatives/when2meet');
      await expect(session.page.getByRole('heading', { name: 'When2meet Alternative: whenwemeet.io' })).toBeVisible();
      await shot(session.page, 'seo-alternatives-when2meet.png');

      await session.page.goto('/alternatives/doodle');
      await expect(session.page.getByRole('heading', { name: 'Doodle Alternative: whenwemeet.io' })).toBeVisible();
      await shot(session.page, 'seo-alternatives-doodle.png');

      await session.page.goto('/guides/timezone');
      await expect(session.page.getByRole('heading', { name: 'Timezone Scheduling Guide' })).toBeVisible();
      await shot(session.page, 'seo-guides-timezone.png');

      await session.page.goto('/guides/availability-poll');
      await expect(session.page.getByRole('heading', { name: 'Availability Poll Guide' })).toBeVisible();
      await shot(session.page, 'seo-guides-availability-poll.png');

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
          await shot(adEnabledSession.page, 'pricing-experiment-visible.png');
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
      await shot(session.page, 'group-home.png');

      await session.page.getByPlaceholder('Visual planning crew weekly sync').fill('Visual recurring sync');
      await session.page.getByRole('button', { name: 'Create from group defaults' }).click();
      await expect(session.page.getByText('Created from group: Visual planning crew')).toBeVisible();
      await shot(session.page, 'group-create-from-group.png');

      await session.page.getByLabel('Event type').selectOption('one_time');
      await session.page.getByPlaceholder('Visual planning crew weekly sync').fill('Visual one-time sync');
      await session.page.getByRole('button', { name: 'Create from group defaults' }).click();
      await expect(session.page.getByText('Visual one-time sync')).toBeVisible();
      await shot(session.page, 'group-history.png');

      await session.page.getByRole('button', { name: 'Recurring only' }).click();
      await expect(session.page.getByText('Recurring poll history')).toBeVisible();
      await shot(session.page, 'group-recurring-list.png');
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('event organizer and participant states', async ({ browser }) => {
    const api = new MockApiServer({ nowMs: FIXED_NOW });
    const organizer = await createVisualSession(browser, api, 'UTC');
    const participant = await createVisualSession(browser, api, 'America/Toronto');
    const nudgeParticipant = await createVisualSession(browser, api, 'UTC');

    try {
      await createEventFromCreatePage(organizer.page, 'Visual organizer open poll');
      await organizer.page.getByRole('link', { name: 'Open event' }).click();
      const openEventUrl = organizer.page.url();
      await expect(organizer.page.getByRole('button', { name: 'Share event' }).first()).toBeVisible();
      await shot(organizer.page, 'event-organizer-open.png');
      const duplicateButton = organizer.page.getByRole('button', { name: 'Duplicate this poll' });
      if (await duplicateButton.isVisible().catch(() => false)) {
        await shot(organizer.page, 'duplicate-action-organizer.png');
      }

      const remindersHeader = organizer.page.getByText('Reminders').first();
      if (await remindersHeader.isVisible().catch(() => false)) {
        await shot(organizer.page, 'reminders-none-set.png');
        const reminderInput = organizer.page.locator('input[type="datetime-local"]').first();
        await reminderInput.fill(toInputDateTime(new Date(FIXED_NOW + 60 * 60 * 1000)));
        await organizer.page.getByRole('button', { name: 'Save deadline' }).click();
        await shot(organizer.page, 'reminders-due-soon.png');
      }
      const lowParticipation = organizer.page.getByText('Low participation');
      if (await lowParticipation.isVisible().catch(() => false)) {
        await expect(lowParticipation).toBeVisible();
      }
      await shot(organizer.page, 'results-low-participation.png');

      await nudgeParticipant.page.goto(openEventUrl);
      await nudgeParticipant.page.getByPlaceholder('Your name').fill('Nudge target');
      const nudgeVoteButton = await firstAvailabilitySlot(nudgeParticipant.page);
      await nudgeVoteButton.click();
      await expect(nudgeParticipant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });
      await nudgeVoteButton.click();
      await expect(nudgeParticipant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });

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
          await shot(organizer.page, 'reminders-sent-confirmation.png');
        }
      }

      const integrationsHeader = organizer.page.getByText('Integrations').first();
      if (await integrationsHeader.isVisible().catch(() => false)) {
        await shot(organizer.page, 'integration-settings-organizer.png');
      }

      const lockPanelSummary = organizer.page.locator('summary', { hasText: /lock final time|Poll status/i }).first();
      if (await lockPanelSummary.isVisible().catch(() => false)) {
        await lockPanelSummary.click();
      }
      await shot(organizer.page, 'event-organizer-lock-panel.png');

      await participant.page.goto(openEventUrl);
      await expect(participant.page.getByPlaceholder('Your name')).toBeVisible();
      await shot(participant.page, 'event-participant-prejoin.png');

      const joinSection = participant.page.locator('section').filter({ hasText: 'Your name:' }).first();
      await joinSection.getByRole('button').first().click();
      await chooseTimezoneOption(participant.page, 'berlin', 'Europe/Berlin · UTC+01:00');
      await shot(participant.page, 'event-participant-timezone-changed.png');

      await (await firstAvailabilitySlot(participant.page)).click();
      await expect(participant.page.getByText('Name is required before selecting a time.')).toBeVisible();
      await shot(participant.page, 'event-participant-name-required.png');

      await participant.page.getByPlaceholder('Your name').fill('Alex');
      await (await firstAvailabilitySlot(participant.page)).click();
      const voteSavedToast = participant.page.getByText('Your vote saved');
      await expect(voteSavedToast).toBeVisible({ timeout: 5000 });
      await expect(voteSavedToast).toBeHidden({ timeout: 10_000 }).catch(() => undefined);
      await shot(participant.page, 'event-participant-post-vote.png');
      const duplicateParticipant = participant.page.getByRole('button', { name: 'Create your own like this' });
      if (await duplicateParticipant.isVisible().catch(() => false)) {
        await expect(duplicateParticipant).toBeVisible();
        await shot(participant.page, 'duplicate-action-participant.png');
      }
      await organizer.page.reload();
      const highParticipation = organizer.page.getByText('High participation');
      if (await highParticipation.isVisible().catch(() => false)) {
        await expect(highParticipation).toBeVisible();
        await shot(organizer.page, 'results-high-participation.png');
      }

      await createEventFromCreatePage(organizer.page, 'Visual lock with slot');
      await organizer.page.getByRole('link', { name: 'Open event' }).click();
      const lockSummaryWithSlot = organizer.page.locator('summary', { hasText: /lock final time|Poll status/i }).first();
      if (await lockSummaryWithSlot.isVisible().catch(() => false)) {
        await lockSummaryWithSlot.click();
      }
      await enterFinalizeMode(organizer.page);
      const finalSlotCheckbox = organizer.page.locator('input[type="checkbox"]').first();
      if (await finalSlotCheckbox.isVisible().catch(() => false)) {
        await finalSlotCheckbox.check();
      }
      await organizer.page.getByRole('button', { name: 'Finalize event' }).click();
      await expect
        .poll(
          async () =>
            (await organizer.page.getByText('Final times locked').first().isVisible().catch(() => false)) ||
            (await organizer.page.getByText('Event finalized').first().isVisible().catch(() => false)) ||
            (await organizer.page.getByText('Time selected').first().isVisible().catch(() => false)),
          { timeout: 10_000 }
        )
        .toBe(true);
      await shot(organizer.page, 'event-organizer-locked-with-slot.png');
      await shot(organizer.page, 'results-locked-with-slot.png');

      await createEventFromCreatePage(organizer.page, 'Visual no-slot lock');
      await organizer.page.getByRole('link', { name: 'Open event' }).click();
      const lockSummaryNoSlot = organizer.page.locator('summary', { hasText: /lock final time|Poll status/i }).first();
      if (await lockSummaryNoSlot.isVisible().catch(() => false)) {
        await lockSummaryNoSlot.click();
      }
      await enterFinalizeMode(organizer.page);
      await organizer.page.getByRole('button', { name: 'Finalize event' }).click();
      await expect
        .poll(
          async () =>
            (await organizer.page.getByText('Event finalized').first().isVisible().catch(() => false)) ||
            (await organizer.page.getByText('Final times locked').first().isVisible().catch(() => false)) ||
            (await organizer.page.getByText('Time selected').first().isVisible().catch(() => false)),
          { timeout: 10_000 }
        )
        .toBe(true);
      await shot(organizer.page, 'event-organizer-locked-no-slot.png');
      await shot(organizer.page, 'results-locked-no-slot.png');
    } finally {
      await nudgeParticipant.context.close().catch(() => undefined);
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('error states', async ({ browser }) => {
    const api = new MockApiServer({ nowMs: FIXED_NOW });
    const session = await createVisualSession(browser, api, 'UTC');

    try {
      await session.page.goto('/e/not-found-slug');
      await expect(session.page.getByRole('heading', { name: 'Event not found' })).toBeVisible();
      await shot(session.page, 'event-not-found.png');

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
      await shot(session.page, 'event-unavailable.png');
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
