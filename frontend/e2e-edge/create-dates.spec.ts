import { expect, test } from '@playwright/test';

import {
  closeAll,
  expectDayInGrid,
  expectNoErrors,
  expectNoRawErrorText,
  fetchEvent,
  grid,
  localDay,
  newUser,
  openCreate,
  pickCalendarDay,
  submitCreate,
} from './support';

// The dates an organizer taps must be exactly the dates voters get, in every timezone.
// Regression: the calendar used UTC date keys, so east of UTC every day was off by one.
for (const timezoneId of ['Asia/Tokyo', 'Europe/Berlin', 'America/Los_Angeles', 'Pacific/Auckland']) {
  test(`one-time dates picked in ${timezoneId} are the dates that get created`, async ({ browser }, testInfo) => {
    const organizer = await newUser(browser, testInfo, timezoneId);
    try {
      const { page } = organizer;
      await openCreate(page);
      await page.getByRole('button', { name: 'One-time' }).click();

      // Today is preselected while the default 08:00-20:00 window still has a 30-minute slot
      // left; later in the evening tomorrow is, so a poll never starts with hours already past.
      const startsToday = await page.evaluate(() => {
        const now = new Date();
        return now.getHours() * 60 + now.getMinutes() + 30 <= 20 * 60;
      });
      const firstDay = await localDay(page, startsToday ? 0 : 1);
      const target = await localDay(page, 3);
      const firstDayCell = page
        .getByRole('grid', { name: 'Date picker' })
        .locator('button[role="gridcell"][aria-pressed="true"]');
      await expect(firstDayCell, 'the first day is preselected and visible').toHaveText(String(Number(firstDay.slice(-2))));

      await pickCalendarDay(page, target);
      await page.getByLabel(/Title/).first().fill(`Dates ${timezoneId}`);
      const created = await submitCreate(page);

      const event = await fetchEvent(page, created.slug);
      expect(event.one_time_dates).toEqual([firstDay, target]);

      await page.goto(created.url);
      await expect(page.getByRole('heading', { name: `Dates ${timezoneId}` })).toBeVisible();
      await expect(grid(page)).toBeVisible();
      const expectedLabel = await page.evaluate((iso) => {
        const [y, m, d] = iso.split('-').map(Number);
        return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      }, target);
      await expectDayInGrid(page, expectedLabel);
      await expectNoRawErrorText(page);
      expectNoErrors(organizer);
    } finally {
      await closeAll([organizer]);
    }
  });
}

test('past dates cannot be selected', async ({ browser }, testInfo) => {
  const organizer = await newUser(browser, testInfo, 'Europe/Berlin');
  try {
    const { page } = organizer;
    await openCreate(page);
    await page.getByRole('button', { name: 'One-time' }).click();
    const yesterday = await localDay(page, -1);
    if ((await localDay(page, 0)).endsWith('-01')) {
      await page.getByRole('button', { name: 'Previous month' }).click();
    }
    const cell = page
      .getByRole('grid', { name: 'Date picker' })
      .locator('button[role="gridcell"]')
      .filter({ hasText: new RegExp(`^${Number(yesterday.slice(-2))}$`) });
    await cell.scrollIntoViewIfNeeded();
    await cell.dispatchEvent('click');
    await expect(cell).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByText('Choose a future date.')).toBeVisible();
    expectNoErrors(organizer);
  } finally {
    await closeAll([organizer]);
  }
});
