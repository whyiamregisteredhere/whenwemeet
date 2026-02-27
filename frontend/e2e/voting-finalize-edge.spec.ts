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

async function createOrganizerEventAndOpen(page: Page, title: string): Promise<string> {
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.locator('button[title^="Start slot"]').first().click();
  await page.getByRole('button', { name: 'Create event' }).click();
  await page.getByRole('link', { name: 'Open event' }).click();
  const slug = new URL(page.url()).pathname.split('/').filter(Boolean).at(-1);
  if (!slug) {
    throw new Error('Missing event slug');
  }
  return slug;
}

test.describe('Voting and finalize edge coverage', () => {
  test('cannot-make brush sends cannot_make payload and marks slot state @feature-d', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');
    const participant = await createSession(browser, api, 'America/Toronto');

    try {
      await createOrganizerEventAndOpen(organizer.page, "Can't make payload");
      const eventUrl = organizer.page.url();

      await participant.page.goto(eventUrl);
      await participant.page.getByPlaceholder('Your name').fill('Participant cannot make');

      const availabilityPayloads: Array<Record<string, unknown>> = [];
      participant.page.on('request', (request) => {
        const url = new URL(request.url());
        if (request.method() === 'PUT' && /\/api\/events\/[^/]+\/participants\/[^/]+\/availability$/.test(url.pathname)) {
          try {
            availabilityPayloads.push(JSON.parse(request.postData() || '{}'));
          } catch {
            availabilityPayloads.push({});
          }
        }
      });

      await participant.page.getByRole('button', { name: "Can't make" }).click();
      const firstSlot = participant.page.locator('[data-testid="availability-grid-surface"] button[aria-label]').first();
      await expect(firstSlot).toBeVisible();
      await firstSlot.click();

      await expect(participant.page.getByText('Your vote saved')).toBeVisible({ timeout: 5000 });
      await expect.poll(() => availabilityPayloads.length, { timeout: 5000 }).toBeGreaterThan(0);
      const payload = availabilityPayloads[0] || {};
      const cannotMake = Array.isArray(payload.cannot_make_slot_start_utc) ? payload.cannot_make_slot_start_utc : [];
      expect(cannotMake.length).toBe(1);
      expect(Array.isArray(payload.slot_start_utc) ? payload.slot_start_utc.length : 0).toBe(0);

      await expect(firstSlot).toHaveClass(/border-rose-600/);
    } finally {
      await participant.context.close().catch(() => undefined);
      await organizer.context.close().catch(() => undefined);
    }
  });

  test('finalize with zero selected slots shows warning and no-slot final state @feature-e', async ({ browser }) => {
    const api = new MockApiServer();
    const organizer = await createSession(browser, api, 'UTC');

    try {
      await createOrganizerEventAndOpen(organizer.page, 'Finalize without slot');

      const finalizeSection = organizer.page.locator('section').filter({ hasText: /Finalize mode/i }).first();
      await finalizeSection.getByRole('button', { name: 'Enter finalize mode' }).click();
      await expect(finalizeSection.getByText('No slot selected. Finalizing now will close voting without a locked time.')).toBeVisible();

      await finalizeSection.getByRole('button', { name: 'Finalize event' }).click();
      await expect(organizer.page.getByText('Event finalized')).toBeVisible();
      await expect(organizer.page.getByText('No final slot was selected.')).toBeVisible();
    } finally {
      await organizer.context.close().catch(() => undefined);
    }
  });
});
