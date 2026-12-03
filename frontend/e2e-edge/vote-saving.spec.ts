import { expect, test, type Page } from '@playwright/test';

import {
  closeAll,
  expectNoErrors,
  joinAsVoter,
  newUser,
  openCreate,
  slotButtons,
  submitCreate,
  waitForSaved,
} from './support';

/** Taps a slot until it is back to "no vote" (the phone list cycles through every answer). */
async function tapUntilCleared(page: Page, index: number): Promise<void> {
  const slot = slotButtons(page).nth(index);
  for (let i = 0; i < 4 && (await slot.getAttribute('aria-pressed')) !== 'false'; i += 1) {
    await slot.click();
  }
  await expect(slot).toHaveAttribute('aria-pressed', 'false');
}

async function createEvent(page: Page, title: string) {
  await openCreate(page);
  await page.getByLabel(/Title/).first().fill(title);
  return submitCreate(page);
}

// An undo must reach the server: a vote that is tapped and then tapped away must stay
// away after a reload, on every device.
test('tap, tap again to undo, reload shows the undo', async ({ browser }, testInfo) => {
  const organizer = await newUser(browser, testInfo, 'America/Toronto');
  const voter = await newUser(browser, testInfo, 'Europe/Berlin');
  try {
    const created = await createEvent(organizer.page, 'Undo check');
    await joinAsVoter(voter.page, created.url, 'Uma');

    const slot = slotButtons(voter.page).nth(0);
    await slot.scrollIntoViewIfNeeded();
    await slot.click();
    await expect(slot).toHaveAttribute('aria-pressed', 'true');
    await waitForSaved(voter.page);

    await tapUntilCleared(voter.page, 0);
    await waitForSaved(voter.page);
    expectNoErrors(voter);

    // Reloading aborts the open long-poll, which WebKit reports as a page error.
    await voter.page.reload();
    await expect(slotButtons(voter.page).nth(0)).toHaveAttribute('aria-pressed', 'false');
    const event = await (await voter.page.request.get(`/api/events/${created.slug}`)).json();
    const counted = ((event.heatmap || []) as Array<{ count: number }>).filter((slot) => slot.count > 0);
    expect(counted).toEqual([]);
  } finally {
    await closeAll([organizer, voter]);
  }
});

// Scrolling the phone slot list must not vote. A scroll is a touch sequence with no click;
// it is dispatched here as raw touch events so it behaves the same on WebKit and Chromium.
test('scrolling the slot list on a phone does not vote', async ({ browser }, testInfo) => {
  const use = testInfo.project.use as { isMobile?: boolean; viewport?: { width: number } };
  test.skip(!use.isMobile || (use.viewport?.width ?? 1000) >= 600, 'phone layouts only');

  const organizer = await newUser(browser, testInfo, 'America/Toronto');
  const voter = await newUser(browser, testInfo, 'Europe/Berlin');
  try {
    const created = await createEvent(organizer.page, 'Scroll check');
    await joinAsVoter(voter.page, created.url, 'Sam');

    const saves: string[] = [];
    voter.page.on('request', (request) => {
      if (request.method() === 'PUT' && request.url().includes('/availability')) saves.push(request.url());
    });

    const slots = slotButtons(voter.page);
    const count = Math.min(await slots.count(), 4);
    expect(count).toBeGreaterThan(0);
    for (let index = 0; index < count; index += 1) {
      const slot = slots.nth(index);
      await slot.scrollIntoViewIfNeeded();
      await slot.evaluate((element) => {
        const fire = (type: string) => {
          let event: Event;
          try {
            event = new TouchEvent(type, { bubbles: true, cancelable: true });
          } catch {
            // WebKit has no TouchEvent constructor; React dispatches on the event type alone.
            event = new Event(type, { bubbles: true, cancelable: true });
          }
          element.dispatchEvent(event);
        };
        fire('touchstart');
        fire('touchmove');
        fire('touchend');
      });
      await expect(slot).toHaveAttribute('aria-pressed', 'false');
    }

    // Long enough for a debounced save to have gone out if anything had changed.
    await voter.page.waitForTimeout(2_500);
    expect(saves).toEqual([]);

    // A real tap still votes.
    await slots.nth(0).tap();
    await expect(slots.nth(0)).toHaveAttribute('aria-pressed', 'true');
    await waitForSaved(voter.page);
    expectNoErrors(voter);
  } finally {
    await closeAll([organizer, voter]);
  }
});
