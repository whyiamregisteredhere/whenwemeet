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
      window.localStorage.setItem('whenwemeet_locale', 'en');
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

async function openMobileSpecificTimes(page: Page): Promise<void> {
  const button = page.getByRole('button', { name: /Pick specific times instead/i });
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.locator('button[title^="Start slot"]').first()).toBeVisible();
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
      const selectedDate = session.page.locator('[role="grid"][aria-label="Date picker"] button[aria-pressed="true"]').first();
      await expect(selectedDate).toBeVisible();
      await selectedDate.click();

      await session.page.getByRole('button', { name: 'Create event' }).click();
      await expect(session.page.getByText('Add at least one date for one-time events.').first()).toBeVisible();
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
      await session.page.getByRole('button', { name: 'Recurring' }).click();
      const weekdaysSection = session.page.getByTestId('recurring-weekday-main-group');
      await expect(weekdaysSection).toBeVisible();

      for (const day of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']) {
        await weekdaysSection.getByRole('button', { name: day, exact: true }).click();
      }

      await session.page.getByRole('button', { name: 'Create event' }).click();
      await expect(session.page.getByText('Select at least one weekday for recurring events.').first()).toBeVisible();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('advanced visible range controls stay constrained and usable @feature-a', async ({ browser }) => {
    const api = new MockApiServer();
    const session = await createSession(browser, api, {
      locale: 'en-US',
      timezoneId: 'UTC'
    });

    try {
      await session.page.goto('/');
      await session.page.getByRole('button', { name: 'Advanced settings' }).click();
      await session.page.getByLabel('Title').fill('Invalid visible range');
      const earliest = session.page.getByLabel('Earliest start time');
      const latest = session.page.getByLabel('Latest end time');
      await earliest.selectOption('09:00');
      await expect(latest.locator('option')).toContainText(['09:30']);
      await latest.selectOption('09:30');
      const firstGridSlot = session.page.locator('button[title^="Start slot"]').first();
      await expect(firstGridSlot).toBeVisible();
      await expect(firstGridSlot).toHaveAttribute('title', /Start slot 09:00 to 09:30/);
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });

  test('very long title keeps the mobile create CTA visible and usable @feature-a', async ({ browser }) => {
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
          'Very long title for mobile create action visibility and reliability validation across the current one-screen flow'
        );

      await openMobileSpecificTimes(session.page);

      const createEvent = session.page.getByRole('button', { name: 'Create event' });
      await expect(createEvent).toBeVisible();
      await expect(createEvent).toBeEnabled();
      await session.page.locator('button[title^="Start slot"]').first().click();
      await createEvent.click();

      await expect(session.page.getByRole('heading', { name: 'Event ready' })).toBeVisible();
    } finally {
      await session.context.close().catch(() => undefined);
    }
  });
});
