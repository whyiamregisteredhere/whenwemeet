import type { Browser, BrowserContext, BrowserContextOptions, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

type Session = {
  context: BrowserContext;
  page: Page;
};

async function createSession(browser: Browser, api: MockApiServer, options: BrowserContextOptions): Promise<Session> {
  const context = await browser.newContext(options);
  await context.addInitScript(() => {
    try {
      window.localStorage.setItem('when2plan_locale', 'en');
    } catch {
      // ignore localStorage setup in tests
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

test.describe('Create validation and layout edge cases', () => {
  test('one-time mode requires at least one date before create @feature-a', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC'
    });

    try {
      await session.page.goto('/');
      await session.page.getByLabel('Title').fill('One-time with no days');
      await session.page.getByRole('button', { name: 'One-time' }).click();

      const oneTimeSection = session.page.locator('section').filter({ has: session.page.getByRole('button', { name: 'Add day' }) }).first();
      const removableDay = oneTimeSection.getByRole('button').filter({ hasText: '×' }).first();
      await expect(removableDay).toBeVisible();
      await removableDay.click();

      await session.page.getByRole('button', { name: 'Create event' }).click();
      await expect(session.page.getByText('Add at least one date for one-time events.')).toBeVisible();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('recurring mode requires at least one weekday before create @feature-a', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC'
    });

    try {
      await session.page.goto('/');
      await session.page.getByLabel('Title').fill('Recurring with no weekdays');
      const weekdaysSection = session.page.locator('section').filter({ hasText: 'Select recurring weekdays' }).first();
      await expect(weekdaysSection).toBeVisible();

      for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']) {
        await weekdaysSection.getByRole('button', { name: day, exact: true }).click();
      }

      await session.page.getByRole('button', { name: 'Create event' }).click();
      await expect(session.page.getByText('Select at least one weekday for recurring events.')).toBeVisible();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('visible range must be at least 15 minutes @feature-a', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC'
    });

    try {
      await session.page.goto('/');
      await session.page.getByRole('button', { name: 'Advanced' }).click();
      await session.page.getByLabel('Title').fill('Invalid visible range');

      await session.page.getByLabel('Earliest start time').fill('09:00');
      await session.page.getByLabel('Latest end time').fill('09:00');
      await session.page.getByRole('button', { name: 'Create event' }).click();

      await expect(session.page.getByText('Choose a visible time range of at least 15 minutes.')).toBeVisible();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('very long title keeps mobile wizard actions visible and clickable @feature-a', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true
    });

    try {
      await session.page.goto('/');
      await session.page
        .getByLabel('Title')
        .fill(
          'Very long title for mobile hot path button visibility and action reliability validation across the full create wizard flow'
        );

      const continueToAvailability = session.page.getByRole('button', { name: 'Continue to availability' });
      await expect(continueToAvailability).toBeVisible();
      await expect(continueToAvailability).toBeEnabled();
      await continueToAvailability.click();

      await session.page.getByRole('button', { name: 'Add block' }).click();
      const continueToShare = session.page.getByRole('button', { name: 'Continue to share' });
      await expect(continueToShare).toBeVisible();
      await continueToShare.click();

      const createEvent = session.page.getByRole('button', { name: 'Create event' });
      await expect(createEvent).toBeVisible();
      await expect(createEvent).toBeEnabled();
      await createEvent.click();

      await expect(session.page.getByRole('heading', { name: 'Event ready' })).toBeVisible();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
