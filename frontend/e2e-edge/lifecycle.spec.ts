import { expect, test } from '@playwright/test';

import {
  closeAll,
  expectNoErrors,
  expectNoRawErrorText,
  grid,
  joinAsVoter,
  newUser,
  openCreate,
  slotButtons,
  submitCreate,
  toggleSlot,
  waitForSaved,
} from './support';

// Happy path end to end on the real API: create -> share -> two voters in other timezones
// -> organizer sees responses -> close voting with a final time -> everyone sees the answer.
test('create, vote from three timezones, close voting, everyone sees the final time', async ({ browser }, testInfo) => {
  const organizer = await newUser(browser, testInfo, 'America/Toronto');
  const voterA = await newUser(browser, testInfo, 'Europe/Berlin');
  const voterB = await newUser(browser, testInfo, 'Asia/Tokyo');
  const users = [organizer, voterA, voterB];
  try {
    await openCreate(organizer.page);
    await organizer.page.getByLabel(/Title/).first().fill('Lifecycle');
    const created = await submitCreate(organizer.page);
    await organizer.page.goto(created.url);
    await expect(organizer.page.getByRole('heading', { name: 'Lifecycle' })).toBeVisible();

    // Voter A marks the first slot; it must persist across a reload.
    await joinAsVoter(voterA.page, created.url, 'Alex');
    await toggleSlot(voterA.page, 0);
    await waitForSaved(voterA.page);
    await voterA.page.reload();
    await expect(slotButtons(voterA.page).nth(0)).toHaveAttribute('aria-pressed', 'true');

    // Voter B marks the same instant from Tokyo (shown at a different local time/day).
    const chosenInstant = await slotButtons(voterA.page).nth(0).getAttribute('data-slot-start-utc');
    await joinAsVoter(voterB.page, created.url, 'Blair');
    const sameSlot = grid(voterB.page).locator(`button[data-slot-start-utc="${chosenInstant}"]`);
    const nextDay = voterB.page.getByRole('button', { name: 'Next day' });
    for (let i = 0; i < 7 && !(await sameSlot.isVisible().catch(() => false)); i += 1) {
      if (!(await nextDay.isEnabled().catch(() => false))) break;
      await nextDay.click();
    }
    await sameSlot.scrollIntoViewIfNeeded();
    await sameSlot.click();
    await expect(sameSlot).toHaveAttribute('aria-pressed', 'true');
    await waitForSaved(voterB.page);

    const event = await (await organizer.page.request.get(`/api/events/${created.slug}`)).json();
    const heatmap = (event.heatmap || []) as Array<{ slot_start_utc: string; count: number }>;
    expect(heatmap.filter((slot) => slot.count > 0).map((slot) => slot.count)).toEqual([2]);

    // Organizer sees both responses without manual refresh, then reload as a fallback.
    await organizer.page.reload();
    await expect(organizer.page.getByText(/2 responses/).first()).toBeVisible();

    // Close voting and lock the agreed time.
    await organizer.page.getByRole('button', { name: 'Close voting' }).first().click();
    const lockChoice = organizer.page.locator('input[type="checkbox"]').first();
    await expect(lockChoice).toBeVisible();
    await lockChoice.check();
    await organizer.page.getByRole('button', { name: 'Close voting and lock selected times' }).click();
    await expect(organizer.page.getByTestId('final-answer-card')).toBeVisible();

    // Voters see the final answer and can no longer change votes.
    for (const voter of [voterA, voterB]) {
      await voter.page.reload();
      await expect(voter.page.getByTestId('final-answer-card')).toBeVisible();
      const firstSlot = slotButtons(voter.page).nth(0);
      if (await grid(voter.page).isVisible().catch(() => false)) {
        const before = await firstSlot.getAttribute('aria-pressed');
        await firstSlot.click({ force: true, trial: false }).catch(() => undefined);
        await expect(firstSlot).toHaveAttribute('aria-pressed', before ?? 'true');
      }
      await expectNoRawErrorText(voter.page);
    }

    const locked = await (await organizer.page.request.get(`/api/events/${created.slug}`)).json();
    expect((locked.event || locked).is_locked).toBeTruthy();
    expectNoErrors(...users);
  } finally {
    await closeAll(users);
  }
});

test('a vote survives a reload on the same device and can be removed again', async ({ browser }, testInfo) => {
  const organizer = await newUser(browser, testInfo, 'UTC');
  const voter = await newUser(browser, testInfo, 'America/Los_Angeles');
  try {
    await openCreate(organizer.page);
    const created = await submitCreate(organizer.page);

    await joinAsVoter(voter.page, created.url, 'Casey');
    await toggleSlot(voter.page, 1);
    await waitForSaved(voter.page);
    await voter.page.reload();
    const slot = slotButtons(voter.page).nth(1);
    await expect(slot).toHaveAttribute('aria-pressed', 'true');

    // Tapping cycles: can make -> if needed -> can't make -> clear. Clear it fully.
    for (let i = 0; i < 3; i += 1) {
      await slot.click();
    }
    await expect(slot).toHaveAttribute('aria-pressed', 'false');
    await waitForSaved(voter.page);
    await voter.page.reload();
    await expect(slotButtons(voter.page).nth(1)).toHaveAttribute('aria-pressed', 'false');
    expectNoErrors(organizer, voter);
  } finally {
    await closeAll([organizer, voter]);
  }
});

test('changing block size warns, clears votes, and keeps participants on the real stack', async ({ browser }, testInfo) => {
  const organizer = await newUser(browser, testInfo, 'UTC');
  const voter = await newUser(browser, testInfo, 'Europe/Berlin');
  try {
    await openCreate(organizer.page);
    const created = await submitCreate(organizer.page);
    await joinAsVoter(voter.page, created.url, 'Duration voter');
    await toggleSlot(voter.page, 0);
    await waitForSaved(voter.page);

    await organizer.page.goto(created.url);
    await organizer.page.getByLabel('Voting block size').selectOption('60');
    await organizer.page.getByRole('button', { name: 'Save block size' }).click();
    await expect(organizer.page.getByRole('dialog')).toContainText('permanently clear every existing availability vote');
    await organizer.page.getByRole('button', { name: 'Reset votes and change' }).click();

    await expect.poll(async () => {
      const event = await (await organizer.page.request.get(`/api/events/${created.slug}`)).json();
      return (event.event || event).slot_duration_minutes;
    }).toBe(60);
    const event = await (await organizer.page.request.get(`/api/events/${created.slug}`)).json();
    expect(event.participants).toHaveLength(1);
    expect(event.heatmap.every((slot: { count: number }) => slot.count === 0)).toBe(true);
    expect(event.slots[0].slot_end_utc).not.toBe(event.slots[0].slot_start_utc);
  } finally {
    await closeAll([organizer, voter]);
  }
});
