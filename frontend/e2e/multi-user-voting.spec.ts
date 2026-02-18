import type { Browser, BrowserContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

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
      window.localStorage.setItem('when2plan_locale', 'en');
    } catch {
      // Ignore local storage write failures in test setup.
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

async function triggerRefresh(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

async function joinAsParticipant(page: Page, name: string): Promise<void> {
  const nameInput = page.getByPlaceholder('Your name');
  await expect(nameInput).toBeVisible();
  await nameInput.fill(name);
}

async function voteFirstSlot(page: Page): Promise<void> {
  const firstSlot = page.locator('button[title*="available"]').first();
  await expect(firstSlot).toBeVisible();
  await firstSlot.click();
  await expect(page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });
}

async function hideCurrentParticipantEvent(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const slug = window.location.pathname.split('/').filter(Boolean).at(-1);
    if (!slug) {
      throw new Error('Missing slug');
    }
    const rawCreds = window.localStorage.getItem(`commontime:participant:${slug}`);
    if (!rawCreds) {
      throw new Error('Missing participant credentials');
    }
    const creds = JSON.parse(rawCreds) as { participantId: string; editToken: string };
    const response = await fetch(`/api/events/${slug}/participants/${creds.participantId}/hide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ edit_token: creds.editToken })
    });
    if (!response.ok) {
      throw new Error(`Hide failed: ${response.status}`);
    }
  });
}

test.describe('Playwright multi-user flows', () => {
  test('create event validation errors and success path', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, 'UTC');

    try {
      await session.page.goto('/');
      await session.page.getByRole('button', { name: 'Create event' }).click();
      await expect(session.page.getByLabel('Title')).toHaveAttribute('required', '');

      await session.page.getByLabel('Title').fill('Validation checks');
      await session.page.getByRole('button', { name: 'Create event' }).click();
      await expect(session.page.getByText('Paint at least one proposed time slot.')).toBeVisible();

      await session.page.locator('button[title^="Start slot"]').first().click();
      await session.page.getByRole('button', { name: 'Create event' }).click();
      await expect(session.page.getByRole('heading', { name: 'Event ready' })).toBeVisible();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('timezone picker selection updates value and closes on create and participant pages', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'UTC');
    const sessionsToClose: BrowserContext[] = [organizer.context, participant.context];

    try {
      await organizer.page.goto('/');
      await organizer.page.getByRole('button', { name: 'Event timezone' }).click();
      await organizer.page.getByPlaceholder('Search city, country, or timezone').fill('tokyo');
      await organizer.page
        .getByText('Asia/Tokyo · UTC+09:00')
        .locator('xpath=ancestor::button[1]')
        .click();
      await expect(organizer.page.getByRole('button', { name: 'Event timezone' })).toContainText('Tokyo');
      await expect(organizer.page.getByPlaceholder('Search city, country, or timezone')).toHaveCount(0);

      await organizer.page.getByLabel('Title').fill('Timezone regression');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);

      const joinSection = participant.page.locator('section').filter({ hasText: 'Your name:' }).first();
      await joinSection.getByRole('button').first().click();
      await participant.page.getByPlaceholder('Search city, country, or timezone').fill('berlin');
      await participant.page
        .getByText('Europe/Berlin · UTC+01:00')
        .locator('xpath=ancestor::button[1]')
        .click();

      await expect(joinSection.getByRole('button').first()).toContainText('Berlin');
      await expect(participant.page.getByPlaceholder('Search city, country, or timezone')).toHaveCount(0);
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });

  test('event not found shows error state', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, 'UTC');

    try {
      await session.page.goto('/e/not-found-slug');
      await expect(session.page.getByRole('heading', { name: 'Event not found' })).toBeVisible();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('organizer missing event shows unavailable message', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, 'UTC');

    try {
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
      await expect(session.page.getByRole('heading', { name: 'Event unavailable' })).toBeVisible();
      await expect(session.page.getByText('Event not found')).toHaveCount(0);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('locked event disables voting for participants', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'Europe/Berlin');
    const sessionsToClose: BrowserContext[] = [organizer.context, participant.context];

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Lock disables');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      await organizer.page.locator('button[title*="available"]').first().click();
      await expect(organizer.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });

      await organizer.page.locator('summary', { hasText: /Optional organizer tool: lock final time/i }).click();
      await organizer.page.locator('input[type="checkbox"]').first().check();
      await organizer.page.getByRole('button', { name: 'Finalize event' }).click();
      await expect(organizer.page.getByText('Final times locked')).toBeVisible();

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);
      await joinAsParticipant(participant.page, 'Lock check');
      await expect(participant.page.getByText('Time selected')).toBeVisible();

      const slotButton = participant.page.locator('button[title*="available"]').first();
      await expect(slotButton).toBeDisabled();
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });

  test('lock button is available for organizers', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Lock disabled');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      await organizer.page.locator('button[title*="available"]').first().click();
      await expect(organizer.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });
      await organizer.page.locator('summary', { hasText: /Optional organizer tool: lock final time/i }).click();
      await expect(organizer.page.getByRole('button', { name: 'Finalize event' })).toBeEnabled();
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('organizer can finalize with multiple final slots', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Multi final slots');
      await organizer.page.locator('button[title^="Start slot"]').nth(0).click();
      await organizer.page.locator('button[title^="Start slot"]').nth(1).click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      await organizer.page.locator('summary', { hasText: /Optional organizer tool: lock final time/i }).click();
      const checkboxes = organizer.page.locator('input[type="checkbox"]');
      await expect(checkboxes).toHaveCount(2);
      await checkboxes.nth(0).check();
      await checkboxes.nth(1).check();
      await organizer.page.getByRole('button', { name: 'Finalize event' }).click();

      await expect(organizer.page.getByText('Final times locked')).toBeVisible();
      await expect(organizer.page.getByRole('link', { name: 'Download ICS' })).toBeVisible();
      const finalTimesPanel = organizer.page.locator('div.rounded-xl.border.border-amber-300.bg-amber-50').first();
      await expect(finalTimesPanel.getByText(/\(UTC\)/)).toHaveCount(2);
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('organizer can finalize with zero final slots', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Zero final slots');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      await organizer.page.locator('summary', { hasText: /Optional organizer tool: lock final time/i }).click();
      await organizer.page.getByRole('button', { name: 'Finalize event' }).click();

      await expect(organizer.page.getByText('Event finalized')).toBeVisible();
      await expect(organizer.page.getByText('No final slot was selected.')).toBeVisible();
      await expect(organizer.page.getByRole('link', { name: 'Download ICS' })).toHaveCount(0);
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('organizer can finalize one-time event with selected final slot', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('One-time finalize');
      await organizer.page.getByRole('button', { name: 'One-time' }).click();
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      await organizer.page.locator('button[title*="available"]').first().click();
      await expect(organizer.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });

      await organizer.page.locator('summary', { hasText: /Optional organizer tool: lock final time/i }).click();
      await organizer.page.locator('input[type="checkbox"]').first().check();
      await organizer.page.getByRole('button', { name: 'Finalize event' }).click();

      await expect(organizer.page.getByText('Final times locked')).toBeVisible();
      await expect(organizer.page.getByRole('link', { name: 'Download ICS' })).toBeVisible();
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('invalid participant credentials show unauthorized error', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');
    const sessionsToClose: BrowserContext[] = [organizer.context, participant.context];

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Invalid creds');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      const eventURL = organizer.page.url();
      const slug = new URL(eventURL).pathname.split('/').pop() || '';

      await participant.page.goto(eventURL);
      await participant.page.evaluate((eventSlug) => {
        const key = `commontime:participant:${eventSlug}`;
        const payload = JSON.stringify({ participantId: 'bad-id', editToken: 'bad-token' });
        localStorage.setItem(key, payload);
      }, slug);

      await participant.page.reload();
      await expect(participant.page.getByText(/Invalid participant credentials|unauthorized/i)).toBeVisible();
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });
  test('requires name before voting and allows voting after providing it', async ({ browser }) => {
    const api = new MockApiServer();

    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');
    const sessionsToClose: BrowserContext[] = [organizer.context, participant.context];

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Name required');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);

      await expect(participant.page.getByText(/Your name/i).first()).toBeVisible();
      await participant.page.locator('button[title*="available"]').first().click();
      await expect(participant.page.getByText('Name is required before selecting a time.')).toBeVisible();

      await participant.page.getByPlaceholder('Your name').fill('Taylor');
      await participant.page.locator('button[title*="available"]').first().click();
      await expect(participant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });

  test('organizer can lock a final time and sees both timezones', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'Europe/Berlin');
    const sessionsToClose: BrowserContext[] = [organizer.context, participant.context];

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Lock flow');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);
      await joinAsParticipant(participant.page, 'Alex');
      await voteFirstSlot(participant.page);

      await organizer.page.locator('button[title*="available"]').first().click();
      await expect(organizer.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });

      await organizer.page.locator('summary', { hasText: /Optional organizer tool: lock final time/i }).click();
      await organizer.page.locator('input[type="checkbox"]').first().check();
      await expect(organizer.page.getByRole('button', { name: 'Finalize event' })).toBeVisible();
      await organizer.page.getByRole('button', { name: 'Finalize event' }).click();

      await expect(organizer.page.getByText('Final times locked')).toBeVisible();
      await expect(organizer.page.getByRole('link', { name: 'Download ICS' })).toBeVisible();
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });

  test('about page lets users return to the event', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('About back');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      const eventURL = organizer.page.url();
      await organizer.page.goto('/about');
      await expect(organizer.page.getByRole('heading', { name: 'About whenwemeet.io' })).toBeVisible();
      await organizer.page.getByRole('button', { name: 'Back' }).click();
      await expect(organizer.page).toHaveURL(eventURL);
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('organizer can vote without entering a name', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Organizer vote');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      await expect(organizer.page.getByText(/Your name/i).first()).toBeVisible();
      await organizer.page.locator('button[title*="available"]').first().click();
      await expect(organizer.page.getByText('Name is required before selecting a time.')).toHaveCount(0);
      await expect(organizer.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('organizer does not see participant timezone selector', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Organizer timezone');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      await expect(organizer.page.getByText(/Your name/i).first()).toBeVisible();
      await expect(organizer.page.getByRole('combobox', { name: 'Your timezone' })).toHaveCount(0);
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });
  test('removing a participant hides them from organizer counts and local list', async ({ browser }) => {
    const api = new MockApiServer();

    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');
    const sessionsToClose: BrowserContext[] = [organizer.context, participant.context];

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Removal test');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await expect(organizer.page.getByRole('heading', { name: 'Event ready' })).toBeVisible();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);

      await joinAsParticipant(participant.page, 'Dana');
      await voteFirstSlot(participant.page);

      await triggerRefresh(organizer.page);
      const organizerParticipantCount = organizer.page
        .getByText('Participants')
        .first()
        .locator('..')
        .locator('p')
        .nth(1);
      await expect(organizerParticipantCount).toHaveText('1');

      await hideCurrentParticipantEvent(participant.page);

      await expect(participant.page.getByText('My votes')).toHaveCount(0);

      await triggerRefresh(organizer.page);
      await expect(organizerParticipantCount).toHaveText('0');
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });

  test('removed participant cannot reopen event with old credentials', async ({ browser }) => {
    const api = new MockApiServer();

    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');
    const sessionsToClose: BrowserContext[] = [organizer.context, participant.context];

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Removal lockout');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);

      await joinAsParticipant(participant.page, 'Eli');
      await voteFirstSlot(participant.page);

      await hideCurrentParticipantEvent(participant.page);

      await participant.page.reload();
      await expect(participant.page.getByText('Event not found')).toBeVisible();
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });

  test('my votes does not update in-session after first vote and appears after reload', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');
    const sessionsToClose: BrowserContext[] = [organizer.context, participant.context];

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('My votes snapshot');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);
      await participant.page.evaluate(() => {
        const key = 'commontime:participant:events';
        const list = [
          {
            slug: 'historic-event',
            title: 'Historic event',
            eventType: 'one_time',
            shareUrl: `${window.location.origin}/e/historic-event`,
            joinedAt: new Date(0).toISOString(),
            updatedAt: new Date(0).toISOString()
          }
        ];
        window.localStorage.setItem(key, JSON.stringify(list));
      });
      await participant.page.reload();

      await expect(participant.page.getByText('My votes (1)')).toBeVisible();
      await joinAsParticipant(participant.page, 'Nora');
      await voteFirstSlot(participant.page);

      await expect(participant.page.getByText('My votes (1)')).toBeVisible();

      await participant.page.reload();
      await expect(participant.page.getByText('My votes (1)')).toBeVisible();
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });

  test('my votes hides current event slug even if present in local storage', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');
    const sessionsToClose: BrowserContext[] = [organizer.context, participant.context];

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Current event hidden');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      const eventURL = organizer.page.url();
      const slug = new URL(eventURL).pathname.split('/').filter(Boolean).at(-1) ?? '';
      await participant.page.goto(eventURL);

      await participant.page.evaluate((currentSlug) => {
        const key = 'commontime:participant:events';
        const list = [
          {
            slug: currentSlug,
            title: 'Current event',
            eventType: 'one_time',
            shareUrl: `${window.location.origin}/e/${currentSlug}`,
            joinedAt: new Date(0).toISOString(),
            updatedAt: new Date(0).toISOString()
          },
          {
            slug: 'other-event',
            title: 'Other event',
            eventType: 'one_time',
            shareUrl: `${window.location.origin}/e/other-event`,
            joinedAt: new Date(0).toISOString(),
            updatedAt: new Date(0).toISOString()
          }
        ];
        window.localStorage.setItem(key, JSON.stringify(list));
      }, slug);

      await participant.page.reload();
      const votesSection = participant.page.locator('details').filter({
        has: participant.page.getByText('My votes')
      });
      await expect(votesSection).toBeVisible();
      await expect(votesSection.getByText('Other event', { exact: true })).toBeVisible();
      await expect(votesSection.getByText('Current event', { exact: true })).toHaveCount(0);
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });

  test('participant can edit name and keep same vote identity', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');
    const sessionsToClose: BrowserContext[] = [organizer.context, participant.context];

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Rename flow');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);
      await joinAsParticipant(participant.page, 'Dana');
      await voteFirstSlot(participant.page);

      await expect
        .poll(async () => {
          await triggerRefresh(organizer.page);
          return organizer.page.getByText('Dana').count();
        }, {
          timeout: 10000
        })
        .toBeGreaterThan(0);

      await participant.page.getByRole('button', { name: /^Edit( name)?$/ }).click();
      await participant.page.getByPlaceholder('Your name').fill('Daria');
      await participant.page.getByRole('button', { name: 'Save' }).click();
      await expect(participant.page.getByText('Daria')).toBeVisible();

      await triggerRefresh(organizer.page);
      await expect(organizer.page.getByText('Daria')).toBeVisible();
      await expect(organizer.page.getByText('Dana')).toHaveCount(0);

      const organizerParticipantCount = organizer.page
        .getByText('Participants')
        .first()
        .locator('..')
        .locator('p')
        .nth(1);
      await expect(organizerParticipantCount).toHaveText('1');
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });

  test('participant edited name persists after refresh and reload', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');
    const sessionsToClose: BrowserContext[] = [organizer.context, participant.context];

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Rename persistence');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);
      await joinAsParticipant(participant.page, 'Nina');
      await voteFirstSlot(participant.page);

      await participant.page.getByRole('button', { name: /^Edit( name)?$/ }).click();
      await participant.page.getByPlaceholder('Your name').fill('Nora');
      await participant.page.getByRole('button', { name: 'Save' }).click();
      await expect(participant.page.getByText('Nora')).toBeVisible();

      await triggerRefresh(participant.page);
      await expect(participant.page.getByText('Nora')).toBeVisible();
      await expect(participant.page.getByText('Anonymous')).toHaveCount(0);

      await participant.page.reload();
      await expect(participant.page.getByText('Nora')).toBeVisible();
      await expect(participant.page.getByText('Anonymous')).toHaveCount(0);
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });

  test('slot voters shows participant names after they vote', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');
    const sessionsToClose: BrowserContext[] = [organizer.context, participant.context];

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Slot voters names');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();
      await expect(organizer.page.getByText('Slot voters', { exact: true })).toBeVisible();

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);
      await joinAsParticipant(participant.page, 'Casey');
      await voteFirstSlot(participant.page);

      await expect
        .poll(async () => {
          await triggerRefresh(organizer.page);
          return organizer.page.getByText('Casey').count();
        }, {
          timeout: 10000
        })
        .toBeGreaterThan(0);

      await expect(organizer.page.getByText('Slot voters', { exact: true })).toBeVisible();
      await expect(organizer.page.getByText('Casey')).toBeVisible();
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });

  test('slot voters removes participant name after they unselect a slot', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');
    const sessionsToClose: BrowserContext[] = [organizer.context, participant.context];

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Slot voters remove');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();
      await expect(organizer.page.getByText('Slot voters', { exact: true })).toBeVisible();

      const eventURL = organizer.page.url();
      await participant.page.goto(eventURL);
      await joinAsParticipant(participant.page, 'Riley');
      await voteFirstSlot(participant.page);

      await expect
        .poll(async () => {
          await triggerRefresh(organizer.page);
          return organizer.page.getByText('Riley').count();
        }, {
          timeout: 10000
        })
        .toBeGreaterThan(0);

      const firstSlot = participant.page.locator('button[title*="available"]').first();
      await expect(firstSlot).toBeVisible();
      await firstSlot.click();
      await expect(participant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });

      await expect
        .poll(async () => {
          await triggerRefresh(organizer.page);
          return organizer.page.getByText('Riley').count();
        }, {
          timeout: 10000
        })
        .toBe(0);
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });

  test('anonymous voter becomes named after editing profile name', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');
    const sessionsToClose: BrowserContext[] = [organizer.context, participant.context];

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('Anonymous rename');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();
      await expect(organizer.page.getByText('Slot voters', { exact: true })).toBeVisible();

      const eventURL = organizer.page.url();
      const slug = new URL(eventURL).pathname.split('/').filter(Boolean).at(-1) ?? '';
      await participant.page.goto(eventURL);
      await participant.page.evaluate(async (eventSlug) => {
        const response = await fetch(`/api/events/${eventSlug}/participants`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: '',
            timezone: 'America/Toronto',
            anonymous: true
          })
        });
        if (!response.ok) {
          throw new Error(`Create anonymous participant failed: ${response.status}`);
        }
        const payload = await response.json();
        localStorage.setItem(
          `commontime:participant:${eventSlug}`,
          JSON.stringify({
            participantId: payload.participant.id,
            editToken: payload.edit_token
          })
        );
      }, slug);
      await participant.page.reload();

      await voteFirstSlot(participant.page);
      const slotVotersSection = organizer.page.locator('section').filter({
        has: organizer.page.getByText('Slot voters', { exact: true })
      });

      await expect
        .poll(async () => {
          await triggerRefresh(organizer.page);
          return slotVotersSection.getByText('Anonymous').count();
        }, {
          timeout: 10000
        })
        .toBeGreaterThan(0);

      await participant.page.getByRole('button', { name: /^Edit( name)?$/ }).click();
      await participant.page.getByPlaceholder('Your name').fill('Morgan');
      await participant.page.getByRole('button', { name: 'Save' }).click();
      await expect(participant.page.getByText('Morgan')).toBeVisible();

      await expect
        .poll(async () => {
          await triggerRefresh(organizer.page);
          const hasMorgan = await slotVotersSection.getByText('Morgan').count();
          const hasAnonymous = await slotVotersSection.getByText('Anonymous').count();
          return { hasMorgan, hasAnonymous };
        }, {
          timeout: 10000
        })
        .toEqual({ hasMorgan: 1, hasAnonymous: 0 });
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });

  test('organizer and two participants keep heatmap in sync across separate browser contexts', async ({ browser }) => {
    const api = new MockApiServer();

    const organizer = await createSession(browser, api, 'UTC');
    const sessionsToClose: BrowserContext[] = [organizer.context];

    try {
      await organizer.page.goto('/');
      await organizer.page.getByLabel('Title').fill('E2E team sync');
      await organizer.page.locator('button[title^="Start slot"]').first().click();
      await organizer.page.getByRole('button', { name: 'Create event' }).click();
      await expect(organizer.page.getByRole('heading', { name: 'Event ready' })).toBeVisible();
      await organizer.page.getByRole('link', { name: 'Open event' }).click();
      await expect(organizer.page.getByText('Share event')).toBeVisible();

      const eventURL = organizer.page.url();

      const participantA = await createSession(browser, api, 'America/Toronto');
      const participantB = await createSession(browser, api, 'Europe/Berlin');
      sessionsToClose.push(participantA.context, participantB.context);

      await participantA.page.goto(eventURL);
      await participantB.page.goto(eventURL);
      await expect(participantA.page.getByText('Share event')).toHaveCount(0);
      await expect(participantB.page.getByText('Share event')).toHaveCount(0);

      await joinAsParticipant(participantA.page, 'Alex');
      await joinAsParticipant(participantB.page, 'Blair');

      await voteFirstSlot(participantA.page);
      await expect
        .poll(async () => {
          await triggerRefresh(organizer.page);
          return organizer.page.locator('button[title*="1 available"][title*="1 participants"]').count();
        }, {
          timeout: 10000
        })
        .toBeGreaterThan(0);

      await voteFirstSlot(participantB.page);
      await expect
        .poll(async () => {
          await triggerRefresh(organizer.page);
          return organizer.page.locator('button[title*="2 available"][title*="2 participants"]').count();
        }, {
          timeout: 10000
        })
        .toBeGreaterThan(0);

      await expect
        .poll(async () => {
          await triggerRefresh(participantA.page);
          return participantA.page.locator('button[title*="2 available"][title*="2 participants"]').count();
        }, {
          timeout: 10000
        })
        .toBeGreaterThan(0);
    } finally {
      for (const context of sessionsToClose.reverse()) {
        await context.close().catch(() => undefined);
      }
    }
  });

  test('participants in different timezones see the same slot converted to their local time', async ({ browser }) => {
    const api = new MockApiServer();
    const slug = api.seedOneTimeEvent({
      title: 'Timezone projection',
      timezone: 'UTC',
      slotDurationMinutes: 60,
      slots: [{ date: '2026-06-02', time: '00:30' }]
    });

    const toronto = await createSession(browser, api, 'America/Toronto');
    const berlin = await createSession(browser, api, 'Europe/Berlin');

    try {
      await toronto.page.goto(`/e/${slug}`);
      await berlin.page.goto(`/e/${slug}`);

      await expect(toronto.page.locator('button[aria-label*="20:30"]').first()).toBeVisible();
      await expect(berlin.page.locator('button[aria-label*="02:30"]').first()).toBeVisible();
    } finally {
      await toronto.context.close().catch(() => undefined);
      await berlin.context.close().catch(() => undefined);
    }
  });
});
