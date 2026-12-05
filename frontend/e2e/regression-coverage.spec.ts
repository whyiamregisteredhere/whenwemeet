import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

const LOAD_TEST_PARTICIPANTS = Number.parseInt(process.env.E2E_PARTICIPANT_COUNT || '20', 10);
const LOAD_TEST_TOTAL = Number.isFinite(LOAD_TEST_PARTICIPANTS) && LOAD_TEST_PARTICIPANTS > 0 ? LOAD_TEST_PARTICIPANTS : 20;

type Session = {
  context: BrowserContext;
  page: Page;
};

async function createSession(browser: Browser, api: MockApiServer, timezoneId: string): Promise<Session> {
  const context = await browser.newContext({
    locale: 'en-US',
    timezoneId
  });
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('whenwemeet_locale', 'en');
    } catch {
      // ignore localStorage setup errors in tests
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

async function chooseTimezoneOption(page: Page, query: string, optionLabelPattern: RegExp): Promise<void> {
  await page.locator('button[aria-haspopup="dialog"]').last().click();
  await page.getByPlaceholder('Search city, country, or timezone').fill(query);
  await page.locator('[role="dialog"]').last().getByRole('option', { name: optionLabelPattern }).first().click();
}

async function joinAndVoteFirstSlot(page: Page, name: string): Promise<void> {
  await page.getByPlaceholder('Your name').fill(name);
  await page.locator('[data-testid="availability-grid-surface"] [role="grid"] button[data-row][data-col]').first().click();
  await expect(page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible({ timeout: 5000 });
}

async function triggerRefresh(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

async function createEventAndOpen(page: Page, title: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.locator('button[title^="Start slot"]').first().click();
  await page.getByRole('button', { name: 'Create event' }).click();

  const openEventLink = page.getByRole('link', { name: 'Open event' });
  if (await openEventLink.count()) {
    await openEventLink.first().click();
    return page.url();
  }

  const savedEventOpenLink = page.getByRole('link', { name: 'Open' }).first();
  await expect(savedEventOpenLink).toBeVisible();
  await savedEventOpenLink.click();
  return page.url();
}

test.describe('Regression coverage', () => {
  test('timezone picker closes after selection on create and voting pages', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'UTC');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByRole('button', { name: 'Advanced settings' }).click();
      await chooseTimezoneOption(organizer.page, 'tokyo', /Tokyo/i);
      await expect(organizer.page.getByTestId('advanced-timezone-group').locator('button[aria-haspopup="dialog"]').first()).toContainText('Tokyo');
      await expect(organizer.page.getByPlaceholder('Search city, country, or timezone')).toHaveCount(0);

      await organizer.page.getByLabel('Title').fill('Timezone close behavior');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      const openEventLink = organizer.page.getByRole('link', { name: 'Open event' });
      if (await openEventLink.count()) {
        await openEventLink.first().click();
      } else {
        const savedEventOpenLink = organizer.page.getByRole('link', { name: 'Open' }).first();
        await expect(savedEventOpenLink).toBeVisible();
        await savedEventOpenLink.click();
      }

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);

      const joinSection = participant.page.locator('section').filter({ hasText: 'Your name:' }).first();
      await joinSection.getByRole('button').first().click();
      await chooseTimezoneOption(participant.page, 'berlin', /Berlin/i);
      await expect(joinSection.locator('button[aria-haspopup="dialog"]').first()).toContainText('Berlin');
      await expect(participant.page.getByPlaceholder('Search city, country, or timezone')).toHaveCount(0);
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('changing participant timezone updates visible grid time labels', async ({ browser }) => {
    const api = new MockApiServer();
    const slug = api.seedOneTimeEvent({
      title: 'Grid timezone conversion',
      timezone: 'UTC',
      slotDurationMinutes: 60,
      slots: [{ date: '2026-01-12', time: '12:00' }]
    });
    const participant = await createSession(browser, api, 'UTC');

    try {
      await participant.page.goto(`/e/${slug}`);

      await expect(participant.page.locator('[data-testid="availability-grid-surface"]').getByText('12:00-13:00').first()).toBeVisible();

      const joinSection = participant.page.locator('section').filter({ hasText: 'Your name:' }).first();
      await joinSection.getByRole('button').first().click();
      await chooseTimezoneOption(participant.page, 'toronto', /Toronto/i);

      const visibleGrid = participant.page.getByTestId('availability-grid-surface');
      await expect(visibleGrid.getByText('07:00-08:00').first()).toBeVisible();
    } finally {
      await participant.context.close().catch(() => undefined);
    }
  });

  test('handles 20 participants voting across three timezones', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participantTimezones = ['America/Toronto', 'Europe/Berlin', 'Asia/Tokyo'] as const;

    try {
      const eventURL = await createEventAndOpen(organizer.page, '20 participant load');
      const slug = new URL(eventURL).pathname.split('/').filter(Boolean).at(-1);
      if (!slug) {
        throw new Error('Missing event slug');
      }

      await organizer.page.evaluate(
        async ({ eventSlug, zones, totalParticipants }) => {
          const eventResponse = await fetch(`/api/events/${eventSlug}`);
          if (!eventResponse.ok) {
            throw new Error(`Failed to load event ${eventResponse.status}`);
          }
          const eventData = await eventResponse.json();
          const slotStartUTC = eventData.slots?.[0]?.slot_start_utc;
          if (!slotStartUTC) {
            throw new Error('No slot available to vote');
          }

          for (let i = 0; i < totalParticipants; i += 1) {
            const timezone = zones[i % zones.length];
            const participantResponse = await fetch(`/api/events/${eventSlug}/participants`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                name: `P${i + 1}`,
                timezone,
                anonymous: false
              })
            });
            if (!participantResponse.ok) {
              throw new Error(`Failed to create participant ${i + 1}: ${participantResponse.status}`);
            }
            const participantPayload = await participantResponse.json();
            const availabilityResponse = await fetch(
              `/api/events/${eventSlug}/participants/${participantPayload.id}/availability`,
              {
                method: 'PUT',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Participant-Id': participantPayload.id,
                  'X-Edit-Token': participantPayload.edit_token
                },
                body: JSON.stringify({
                  timezone,
                  edit_token: participantPayload.edit_token,
                  slot_start_utc: [slotStartUTC],
                  if_needed_slot_start_utc: []
                })
              }
            );
            if (!availabilityResponse.ok) {
              throw new Error(`Failed to vote for participant ${i + 1}: ${availabilityResponse.status}`);
            }
          }
        },
        { eventSlug: slug, zones: participantTimezones, totalParticipants: LOAD_TEST_TOTAL }
      );

      await organizer.page.reload();
      await expect(organizer.page.getByText(`${LOAD_TEST_TOTAL} responses so far`)).toBeVisible({ timeout: 15000 });
      await expect(organizer.page.getByText('Response heatmap', { exact: true })).toBeVisible({ timeout: 15000 });
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('saved locale updates localized create copy for key locales', async ({ browser }) => {
    const api = new MockApiServer();
    const context = await browser.newContext({
      locale: 'en-US',
      timezoneId: 'UTC'
    });
    await api.install(context);
    const page = await context.newPage();
    const expectations: Array<{ locale: string; heading: string }> = [
      { locale: 'en', heading: 'Create event' },
      { locale: 'uk', heading: 'Створити подію' },
      { locale: 'pl', heading: 'Utwórz wydarzenie' },
      { locale: 'de', heading: 'Veranstaltung erstellen' },
      { locale: 'es', heading: 'Crear evento' },
      { locale: 'hi', heading: 'ईवेंट बनाएं' }
    ];

    try {
      await page.goto('/');
      for (const entry of expectations) {
        await page.evaluate((locale) => {
          window.localStorage.setItem('whenwemeet_locale', locale);
        }, entry.locale);
        await page.reload();
        await expect(page.locator('h1', { hasText: entry.heading })).toBeVisible();
      }
    } finally {
      await context.close().catch(() => undefined);
    }
  });

  test('default light theme keeps timezone selected option readable', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, 'UTC');

    try {
      await session.page.goto('/');
      await session.page.getByRole('button', { name: 'Advanced settings' }).click();
      await session.page.getByTestId('advanced-timezone-group').locator('button[aria-haspopup="dialog"]').first().click();

      const selectedOption = session.page.locator('button[data-selected="true"]').first();
      await expect(selectedOption).toBeVisible();

      const contrastRatio = await selectedOption.evaluate((el) => {
        const parseRGB = (value: string): [number, number, number] => {
          const match = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
          if (!match) {
            return [0, 0, 0];
          }
          return [Number.parseInt(match[1], 10), Number.parseInt(match[2], 10), Number.parseInt(match[3], 10)];
        };
        const toLuminance = ([r, g, b]: [number, number, number]): number => {
          const channel = [r, g, b].map((v) => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * channel[0] + 0.7152 * channel[1] + 0.0722 * channel[2];
        };
        const ratio = (a: number, b: number): number => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

        const rowStyle = window.getComputedStyle(el);
        const label = el.querySelector('span');
        if (!label) {
          return 0;
        }
        const textColor = window.getComputedStyle(label).color;
        const bgLum = toLuminance(parseRGB(rowStyle.backgroundColor));
        const textLum = toLuminance(parseRGB(textColor));
        return ratio(bgLum, textLum);
      });
      expect(contrastRatio).toBeGreaterThanOrEqual(4.5);
      const themeState = await session.page.evaluate(() => ({
        theme: document.documentElement.dataset.theme,
        preference: document.documentElement.dataset.themePreference
      }));
      // Default preference follows the system (Auto); the test browser is in light mode.
      expect(themeState).toEqual({ theme: 'light', preference: 'system' });
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
