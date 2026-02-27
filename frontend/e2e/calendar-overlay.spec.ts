import { expect, test } from '@playwright/test';

import { MockApiServer } from './support/mockApi';

test.describe('Calendar overlay import flow @feature-11', () => {
  test('imports ICS file and applies suggested slots', async ({ browser }) => {
    const api = new MockApiServer();
    const context = await browser.newContext({
      locale: 'en-US',
      timezoneId: 'UTC'
    });
    await context.addInitScript(() => {
      try {
        window.localStorage.setItem('when2plan_locale', 'en');
      } catch {
        // ignore local storage setup in tests
      }
      Object.defineProperty(window, 'EventSource', {
        configurable: true,
        value: undefined
      });
    });
    await api.install(context);
    const page = await context.newPage();

    try {
      await page.goto('/');
      await page.getByRole('button', { name: 'Advanced' }).click();
      await expect(page.getByText('Calendar overlay (beta)')).toBeVisible();

      await page.getByLabel('Import ICS file').setInputFiles({
        name: 'calendar.ics',
        mimeType: 'text/calendar',
        buffer: Buffer.from(
          ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'DTSTART:20260105T090000Z', 'DTEND:20260105T100000Z', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
        )
      });

      await expect(page.getByText(/Source: calendar\.ics/)).toBeVisible();
      await expect(page.getByText('Busy blocks:')).toContainText('Busy blocks: 5');
      await expect(page.getByText('Suggestions:')).toContainText('Suggestions:');

      const busySlot = page.getByRole('button', { name: /Mon 09:00/ });
      await expect(busySlot).toHaveClass(/bg-rose-50/);

      await page.getByRole('button', { name: 'Apply suggested free slots' }).click();
      const suggestedSlot = page.getByRole('button', { name: /Mon 10:00/ });
      await expect(suggestedSlot).toHaveClass(/bg-teal-600/);
    } finally {
      await context.close().catch(() => undefined);
    }
  });

  test('reset overlay clears busy/suggestion counters and source label', async ({ browser }) => {
    const api = new MockApiServer();
    const context = await browser.newContext({
      locale: 'en-US',
      timezoneId: 'UTC'
    });
    await context.addInitScript(() => {
      try {
        window.localStorage.setItem('when2plan_locale', 'en');
      } catch {
        // ignore local storage setup in tests
      }
      Object.defineProperty(window, 'EventSource', {
        configurable: true,
        value: undefined
      });
    });
    await api.install(context);
    const page = await context.newPage();

    try {
      await page.goto('/');
      await page.getByRole('button', { name: 'Advanced' }).click();
      await expect(page.getByText('Calendar overlay (beta)')).toBeVisible();

      await page.getByLabel('Import ICS file').setInputFiles({
        name: 'calendar.ics',
        mimeType: 'text/calendar',
        buffer: Buffer.from(
          ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'DTSTART:20260105T090000Z', 'DTEND:20260105T100000Z', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
        )
      });

      await expect(page.getByText(/Source: calendar\.ics/)).toBeVisible();
      await expect(page.getByText('Busy blocks:')).toContainText('Busy blocks: 5');
      await expect(page.getByText('Suggestions:')).not.toContainText('Suggestions: 0');

      await page.getByRole('button', { name: 'Reset overlay' }).click();
      await expect(page.getByText(/Source: none/)).toBeVisible();
      await expect(page.getByText('Busy blocks:')).toContainText('Busy blocks: 0');
      await expect(page.getByText('Suggestions:')).toContainText('Suggestions: 0');
    } finally {
      await context.close().catch(() => undefined);
    }
  });
});
