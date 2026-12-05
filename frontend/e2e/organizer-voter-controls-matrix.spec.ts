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
  title: string;
};

async function setOrganizerAuth(page: Page, slug: string, organizerToken: string): Promise<void> {
  await page.goto('/');
  await page.evaluate(({ eventSlug, token }) => {
    const key = `whenwemeet:org:${eventSlug}`;
    localStorage.setItem(key, token);
    const cookieKey = `${encodeURIComponent(key)}`;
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
      window.localStorage.setItem('whenwemeet_locale', 'en');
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
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  return {
    slug,
    organizerToken,
    eventUrl: page.url(),
    title
  };
}

async function waitForEventReady(page: Page, title: string): Promise<void> {
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByTestId('availability-grid-surface')).toBeVisible();
}

async function slotButtonByIndex(page: Page, index = 0) {
  const primaryButtons = page.getByRole('grid', { name: 'Availability grid' }).locator('button');
  const fallbackButtons = page.locator('[data-testid="availability-grid-surface"] button');
  const buttons = (await primaryButtons.count()) > 0 ? primaryButtons : fallbackButtons;
  const count = await buttons.count();
  let matched = -1;
  for (let i = 0; i < count; i += 1) {
    const label = ((await buttons.nth(i).getAttribute('aria-label')) || (await buttons.nth(i).getAttribute('title')) || '').trim();
    const text = ((await buttons.nth(i).textContent()) || '').trim();
    if (label && !/\d{1,2}:\d{2}/.test(label) && !/\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}/.test(text)) {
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
test('organizer desktop controls are interactive across status, share, naming, and slot-review modes @controls', async ({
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
      await waitForEventReady(participantA.page, seeded.title);
      await participantA.page.getByPlaceholder('Your name').fill('Alex');
      await (await slotButtonByIndex(participantA.page, 0)).click();

      await participantB.page.goto(eventUrl);
      await waitForEventReady(participantB.page, seeded.title);
      await participantB.page.getByPlaceholder('Your name').fill('Yuki');
      await participantB.page.getByRole('button', { name: 'If needed', exact: true }).click();
      await (await slotButtonByIndex(participantB.page, 0)).click();

      await setOrganizerAuth(organizer.page, seeded.slug, seeded.organizerToken);
      await organizer.page.goto(`/e/${seeded.slug}`);
      await waitForEventReady(organizer.page, seeded.title);

      // Only this event is saved, so there is no other-events list to open.
      await expect(organizer.page.locator('details').filter({ hasText: /Your events \(/i })).toHaveCount(0);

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

      const closeVoting = organizer.page.getByRole('button', { name: 'Close voting' }).first();
      await closeVoting.click();
      await expect(organizer.page.getByRole('button', { name: /Close voting and lock selected times|Close voting without final time/ })).toBeVisible();
      await organizer.page.getByRole('button', { name: 'Cancel close' }).click();
      await expect(organizer.page.getByRole('button', { name: 'Cancel close' })).toHaveCount(0);

      const slotVotersPanel = organizer.page.getByTestId('slot-voters-panel');
      await expect(slotVotersPanel).toBeVisible();
      await slotVotersPanel.locator('summary').click();
      await expect(slotVotersPanel).toHaveAttribute('open', '');

      const organizerPanelSummary = organizer.page.getByText('Organizer panel', { exact: true });
      if (await organizerPanelSummary.isVisible().catch(() => false)) {
        await organizerPanelSummary.click();
      }

    } finally {
      await participantB.context.close().catch(() => undefined);
      await participantA.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

test('voter desktop controls support join gating and vote types @controls', async ({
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
      await waitForEventReady(participant.page, seeded.title);
      await expect(participant.page.getByText('Enter your name first, then tap times on the grid.')).toBeVisible();

      const firstSlot = await slotButtonByIndex(participant.page, 0);
      await expect(firstSlot).toBeDisabled();
      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toHaveCount(0);

      await participant.page.getByPlaceholder('Your name').fill('Participant Matrix');

      await participant.page.getByRole('button', { name: 'Can make', exact: true }).click();
      await (await slotButtonByIndex(participant.page, 0)).click();

      await participant.page.getByRole('button', { name: 'If needed', exact: true }).click();
      await expect(participant.page.getByRole('button', { name: 'If needed', exact: true })).toHaveClass(/bg-amber-500/);
      await (await slotButtonByIndex(participant.page, 1)).click();

      await participant.page.getByRole('button', { name: "Can't make" }).click();
      await expect(participant.page.getByRole('button', { name: "Can't make" })).toHaveClass(/bg-rose-600/);
      await (await slotButtonByIndex(participant.page, 2)).click();

      await expect(participant.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible();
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
      await waitForEventReady(organizerMobile.page, seeded.title);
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
      await waitForEventReady(participantMobile.page, seeded.title);
      await participantMobile.page.getByPlaceholder('Your name').fill('Mobile voter');
      const firstSlot = await slotButtonByIndex(participantMobile.page, 0);
      await firstSlot.click();
      await expect(participantMobile.page.locator('[data-testid="vote-save-status"][data-state="saved"]')).toBeVisible();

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
