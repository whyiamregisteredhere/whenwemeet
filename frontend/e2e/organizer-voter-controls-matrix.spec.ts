import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

type CreatedOrganizerEvent = {
  slug: string;
  organizerToken: string;
  eventUrl: string;
};

async function setOrganizerAuth(page: Page, slug: string, organizerToken: string): Promise<void> {
  await page.goto('/');
  await page.evaluate(({ eventSlug, token }) => {
    const key = `commontime:org:${eventSlug}`;
    localStorage.setItem(key, token);
    const cookieKey = `ct_${encodeURIComponent(key)}`;
    document.cookie = `${cookieKey}=${encodeURIComponent(token)}; Max-Age=${3650 * 24 * 60 * 60}; Path=/; SameSite=Lax`;
  }, { eventSlug: slug, token: organizerToken });
}

async function createSession(
  browser: Browser,
  api: MockApiServer,
  timezoneId: string,
  options?: { mobile?: boolean }
): Promise<Session> {
  const browserName = browser.browserType().name();
  const context = await browser.newContext(
    options?.mobile
      ? {
          locale: 'en-US',
          timezoneId,
          viewport: { width: 390, height: 844 },
          ...(browserName === 'firefox' ? {} : { isMobile: true }),
          hasTouch: true
        }
      : {
          locale: 'en-US',
          timezoneId
        }
  );

  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('when2plan_locale', 'en');
    } catch {
      // Ignore local storage failures in test setup.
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

async function createEventAndOpenOrganizer(page: Page, title: string): Promise<CreatedOrganizerEvent> {
  await page.goto('/');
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
          { weekday: 4, time: '08:30' },
          { weekday: 5, time: '08:30' }
        ]
      })
    });
    const text = await res.text();
    return {
      ok: res.ok,
      status: res.status,
      body: text
    };
  }, { eventTitle: title });
  expect(payload.ok).toBeTruthy();
  const created = JSON.parse(payload.body || '{}');
  const slug = String(created.slug || '');
  const organizerToken = String(created.organizer_token || '');
  if (!slug || !organizerToken) {
    throw new Error('Failed to seed organizer event');
  }

  await setOrganizerAuth(page, slug, organizerToken);

  await page.goto(`/e/${slug}`);
  await expect(page).toHaveURL(new RegExp(`/e/${slug}$`));
  return {
    slug,
    organizerToken,
    eventUrl: page.url()
  };
}

async function slotButtonByIndex(page: Page, index = 0) {
  const buttons = page.locator('[data-testid="availability-grid-surface"] button[aria-label]');
  const count = await buttons.count();
  let matched = -1;
  for (let i = 0; i < count; i += 1) {
    const label = (await buttons.nth(i).getAttribute('aria-label')) || '';
    if (!/\d{1,2}:\d{2}/.test(label)) {
      continue;
    }
    matched += 1;
    if (matched === index) {
      return buttons.nth(i);
    }
  }
  throw new Error(`No slot button found for index ${index}`);
}

test.describe('Organizer/voter enabled controls matrix', () => {
  test('organizer desktop controls are interactive across status, share, name, and locale/theme modes @controls', async ({
    browser
  }) => {
    test.setTimeout(120_000);

    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participantA = await createSession(browser, api, 'America/Toronto');
    const participantB = await createSession(browser, api, 'Asia/Tokyo');

    try {
      const seeded = await createEventAndOpenOrganizer(organizer.page, 'Organizer control matrix');
      const eventUrl = seeded.eventUrl;

      await participantA.page.goto(eventUrl);
      await participantA.page.getByPlaceholder('Your name').fill('Alex');
      await (await slotButtonByIndex(participantA.page, 0)).click();
      await expect(participantA.page.getByText('Your vote saved')).toBeVisible();

      await participantB.page.goto(eventUrl);
      await participantB.page.getByPlaceholder('Your name').fill('Yuki');
      await participantB.page.getByRole('button', { name: 'If needed' }).click();
      await (await slotButtonByIndex(participantB.page, 0)).click();
      await expect(participantB.page.getByText('Your vote saved')).toBeVisible();

      await setOrganizerAuth(organizer.page, seeded.slug, seeded.organizerToken);
      await organizer.page.goto(`/e/${seeded.slug}`);

      const themeAuto = organizer.page.getByRole('button', { name: 'Auto', exact: true }).first();
      const themeLight = organizer.page.getByRole('button', { name: 'Light', exact: true }).first();
      const themeDark = organizer.page.getByRole('button', { name: 'Dark', exact: true }).first();
      await themeLight.click();
      await expect(themeLight).toHaveClass(/text-white/);
      await themeDark.click();
      await expect(themeDark).toHaveClass(/text-white/);
      await themeAuto.click();
      await expect(themeAuto).toHaveClass(/text-white/);

      const eventsDetails = organizer.page.locator('details').filter({ hasText: /Your events \(/i }).first();
      await eventsDetails.locator('summary').click();
      await expect(eventsDetails).toHaveAttribute('open', '');

      const titleInput = organizer.page.getByLabel('Event name');
      await titleInput.fill('Organizer control matrix renamed');
      await organizer.page.getByRole('button', { name: 'Save name' }).click();
      await expect(titleInput).toHaveValue('Organizer control matrix renamed');

      const sharePanel = organizer.page.getByTestId('organizer-share-panel');
      const primaryShareAction = sharePanel.getByRole('button', { name: /Share event|Copy link|Copied|Share/i }).first();
      await primaryShareAction.click();
      const shareDialog = organizer.page.getByRole('dialog', { name: 'Share event' });
      if (await shareDialog.isVisible().catch(() => false)) {
        await expect(shareDialog.getByRole('button', { name: 'Copy link' })).toBeVisible();
        await expect(shareDialog.getByRole('button', { name: 'Share' })).toBeVisible();
        await expect(shareDialog.getByRole('link', { name: 'Email' })).toBeVisible();
        await expect(shareDialog.getByRole('button', { name: 'QR code' })).toBeVisible();
        await shareDialog.getByRole('button', { name: 'Close' }).click();
      }

      await sharePanel.getByRole('button', { name: 'Copy link' }).click();
      await expect(sharePanel.getByRole('button', { name: /Copy link|Copied/i })).toBeVisible();
      await expect(sharePanel.getByRole('link', { name: 'Email' })).toHaveAttribute('href', /mailto:/);
      await sharePanel.getByRole('button', { name: 'QR code' }).click();
      const qrDialog = organizer.page.getByRole('dialog', { name: 'Event QR code' });
      await expect(qrDialog).toBeVisible();
      await qrDialog.getByRole('button', { name: 'Close' }).click();

      const closeVoting = organizer.page.getByRole('button', { name: 'Close voting' });
      await closeVoting.click();
      await expect(organizer.page.getByRole('button', { name: 'Finalize event' })).toBeVisible();
      await organizer.page.getByRole('button', { name: 'Cancel close' }).click();
      await expect(organizer.page.getByRole('button', { name: 'Finalize event' })).toHaveCount(0);

      const slotVotersPanel = organizer.page.getByTestId('slot-voters-panel');
      await expect(slotVotersPanel).toBeVisible();
      await slotVotersPanel.locator('summary').click();
      await expect(slotVotersPanel).toHaveAttribute('open', '');
      await expect
        .poll(
          async () => {
            const hasAlex = await slotVotersPanel.getByText('Alex').count();
            const hasAnonymous = await slotVotersPanel.getByText('Anonymous').count();
            const hasPositiveVoters = await slotVotersPanel.getByText(/Voters:\s*[1-9]/).count();
            return hasAlex > 0 || hasAnonymous > 0 || hasPositiveVoters > 0;
          },
          { timeout: 15_000 }
        )
        .toBe(true);

      const organizerPanelSummary = organizer.page.getByText('Organizer panel', { exact: true });
      if (await organizerPanelSummary.isVisible().catch(() => false)) {
        await organizerPanelSummary.click();
      }

      await expect(organizer.page.getByTestId('organizer-consensus-card').getByText('Best time spots')).toBeVisible();
      await expect(
        organizer.page.getByTestId('organizer-consensus-card').getByText(/Recommendations unlock after \d+ votes/i)
      ).toBeVisible();
      await expect(organizer.page.getByRole('button', { name: 'Choose this time' })).toHaveCount(0);

      const languageSelect = organizer.page.locator('select').first();
      for (const locale of ['uk', 'zh-Hans', 'es', 'hi', 'fr', 'de', 'pt-BR', 'pl', 'en']) {
        await languageSelect.selectOption(locale);
        await expect(languageSelect).toHaveValue(locale);
      }
    } finally {
      await participantB.context.close().catch(() => undefined);
      await participantA.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('voter desktop controls support join gating, vote types, optional email, timezone, and locale/theme modes @controls', async ({
    browser
  }) => {
    test.setTimeout(120_000);

    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');

    try {
      const seeded = await createEventAndOpenOrganizer(organizer.page, 'Voter control matrix');
      const eventUrl = seeded.eventUrl;
      await participant.page.goto(eventUrl);

      const firstSlot = await slotButtonByIndex(participant.page, 0);
      await firstSlot.click();
      await expect(participant.page.getByText('Name is required before selecting a time.')).toBeVisible();

      const joinSection = participant.page.locator('section').filter({ hasText: 'Your name:' }).first();
      await joinSection.getByRole('button', { name: 'Change timezone' }).click();
      await joinSection.locator('button[aria-haspopup="dialog"]').first().click();
      await participant.page.getByPlaceholder('Search city, country, or timezone').fill('berlin');
      await participant.page.getByText('Berlin, Germany').locator('xpath=ancestor::button[1]').click();
      await expect(participant.page.getByText('Your timezone: Europe/Berlin')).toBeVisible();

      await participant.page.getByPlaceholder('Your name').fill('Participant Matrix');
      await expect(participant.page.getByLabel('Email me when final time is selected')).toHaveCount(0);
      await participant.page.getByRole('button', { name: 'Advanced' }).click();
      await participant.page.getByLabel('Email me when final time is selected').click();
      await participant.page.getByPlaceholder('Optional email (you@example.com)').fill('participant@example.com');

      await participant.page.getByRole('button', { name: 'Can make' }).click();
      await (await slotButtonByIndex(participant.page, 0)).click();

      await participant.page.getByRole('button', { name: 'If needed' }).click();
      await expect(participant.page.getByRole('button', { name: 'If needed' })).toHaveClass(/bg-amber-500/);
      await (await slotButtonByIndex(participant.page, 1)).click();

      await participant.page.getByRole('button', { name: "Can't make" }).click();
      await expect(participant.page.getByRole('button', { name: "Can't make" })).toHaveClass(/bg-rose-600/);
      await (await slotButtonByIndex(participant.page, 2)).click();

      await expect(participant.page.getByText('Your vote saved')).toBeVisible();
      await expect(participant.page.getByRole('link', { name: /Create your own poll|Create your own like this|Plan your own/i })).toBeVisible();
      await expect(participant.page.getByText('Your timezone: Europe/Berlin')).toBeVisible();
      const participantGrid = participant.page.getByTestId('availability-grid-surface');
      await expect(participantGrid).toBeVisible();
      const participantMemoryCard = participant.page.getByTestId('participant-memory-card');
      if (await participantMemoryCard.isVisible().catch(() => false)) {
        const gridColumnBox = await participantGrid.boundingBox();
        const memoryBox = await participantMemoryCard.boundingBox();
        if (!gridColumnBox || !memoryBox) {
          throw new Error('Missing participant desktop layout bounds');
        }
        expect(memoryBox.x).toBeLessThan(gridColumnBox.x);
      }

      const themeAuto = participant.page.getByRole('button', { name: 'Auto', exact: true }).first();
      const themeLight = participant.page.getByRole('button', { name: 'Light', exact: true }).first();
      const themeDark = participant.page.getByRole('button', { name: 'Dark', exact: true }).first();
      await themeLight.click();
      await expect(themeLight).toHaveClass(/text-white/);
      await themeDark.click();
      await expect(themeDark).toHaveClass(/text-white/);
      await themeAuto.click();
      await expect(themeAuto).toHaveClass(/text-white/);

      const languageSelect = participant.page.locator('select').first();
      for (const locale of ['uk', 'zh-Hans', 'es', 'hi', 'fr', 'de', 'pt-BR', 'pl', 'en']) {
        await languageSelect.selectOption(locale);
        await expect(languageSelect).toHaveValue(locale);
      }
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('mobile organizer and voter core controls stay reachable and clickable @controls @mobile', async ({ browser }) => {
    const api = new MockApiServer();
    const organizerDesktop = await createSession(browser, api, 'UTC');
    const organizerMobile = await createSession(browser, api, 'UTC', { mobile: true });
    const participantMobile = await createSession(browser, api, 'America/Toronto', { mobile: true });

    try {
      const seeded = await createEventAndOpenOrganizer(organizerDesktop.page, 'Mobile control matrix');
      const eventUrl = seeded.eventUrl;
      await setOrganizerAuth(organizerMobile.page, seeded.slug, seeded.organizerToken);

      await organizerMobile.page.goto(eventUrl);
      const organizerPanelSummary = organizerMobile.page.getByText('Organizer panel', { exact: true });
      if (await organizerPanelSummary.isVisible().catch(() => false)) {
        await organizerPanelSummary.click();
      }
      const sharePanel = organizerMobile.page.getByTestId('organizer-share-panel');
      await sharePanel.getByRole('button', { name: /Share event|Copy link|Copied|Share/i }).first().click();
      const shareDialog = organizerMobile.page.getByRole('dialog', { name: 'Share event' });
      if (await shareDialog.isVisible().catch(() => false)) {
        await expect(shareDialog.getByRole('button', { name: 'Copy link' })).toBeVisible();
        await expect(shareDialog.getByRole('button', { name: 'QR code' })).toBeVisible();
        await shareDialog.getByRole('button', { name: 'Close' }).click();
      }

      await participantMobile.page.goto(eventUrl);
      await participantMobile.page.getByPlaceholder('Your name').fill('Mobile voter');
      await participantMobile.page.getByRole('button', { name: "Can't make" }).click();
      const firstSlot = await slotButtonByIndex(participantMobile.page, 0);
      await firstSlot.click();
      const voteSaved = participantMobile.page.getByText('Your vote saved');
      if (!(await voteSaved.isVisible().catch(() => false))) {
        await expect(firstSlot).toHaveAttribute('title', /can't make|cannot make/i, { timeout: 5000 });
      }

      const horizontalOverflow = await participantMobile.page.evaluate(() => {
        const root = document.documentElement;
        return root.scrollWidth - root.clientWidth;
      });
      expect(horizontalOverflow).toBeLessThanOrEqual(1);
    } finally {
      await participantMobile.context.close().catch(() => undefined);
      await organizerMobile.context.close().catch(() => undefined);
      await organizerDesktop.context.close().catch(() => undefined);
    }
  });
});
