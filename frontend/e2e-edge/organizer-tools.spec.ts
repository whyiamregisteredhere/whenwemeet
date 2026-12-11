import { expect, test, type Page } from '@playwright/test';

import {
  closeAll,
  expectNoErrors,
  expectNoRawErrorText,
  fetchEvent,
  joinAsVoter,
  localDay,
  newUser,
  openCreate,
  toggleSlot,
  waitForSaved,
  type User,
} from './support';

// Organizer and participant edits on the real API. These calls once disagreed with the
// handlers (PATCH answered { ok: true }, restore ignored the link token) while the mocked
// suite stayed green.

async function createEvent(page: Page, title: string): Promise<{ slug: string; url: string; organizerToken: string }> {
  await openCreate(page);
  await page.getByLabel(/Title/).first().fill(title);
  const responsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/events'
  );
  await page.getByRole('button', { name: 'Create event' }).click();
  const response = await responsePromise;
  expect(response.status(), 'create event status').toBe(201);
  const payload = (await response.json()) as { slug: string; organizer_token: string };
  return {
    slug: payload.slug,
    url: new URL(`/e/${payload.slug}`, page.url()).toString(),
    organizerToken: payload.organizer_token,
  };
}

// WebKit reports the long-poll that a reload or navigation cancels as an uncaught "access
// control checks" error. Not what these tests check; tracked as a separate issue.
function withoutAbortedLongPoll(users: User[]): User[] {
  for (const user of users) {
    const kept = user.errors.filter((e) => !/\/long-poll\?.*due to access control checks/.test(e));
    user.errors.splice(0, user.errors.length, ...kept);
  }
  return users;
}

async function renameEvent(page: Page, title: string): Promise<void> {
  const input = page.locator('#organizer-event-title');
  await input.scrollIntoViewIfNeeded();
  await input.fill(title);
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && /\/api\/events\/[^/]+$/.test(new URL(r.url()).pathname));
  await page.getByRole('button', { name: 'Save name' }).click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByText('Event name updated.')).toBeVisible();
}

test('organizer renames the event; the new name survives a reload', async ({ browser }, testInfo) => {
  const organizer = await newUser(browser, testInfo, 'Europe/London');
  try {
    const created = await createEvent(organizer.page, 'Before rename');
    await organizer.page.goto(created.url);
    await expect(organizer.page.getByRole('heading', { name: 'Before rename' })).toBeVisible();

    await renameEvent(organizer.page, 'After rename');
    await expect(organizer.page.getByRole('heading', { name: 'After rename' })).toBeVisible();

    await organizer.page.reload();
    await expect(organizer.page.getByRole('heading', { name: 'After rename' })).toBeVisible();
    expect((await fetchEvent(organizer.page, created.slug)).title).toBe('After rename');
    await expectNoRawErrorText(organizer.page);
    expectNoErrors(...withoutAbortedLongPoll([organizer]));
  } finally {
    await closeAll([organizer]);
  }
});

test('participant renames themselves; the organizer sees the new name', async ({ browser }, testInfo) => {
  const organizer = await newUser(browser, testInfo, 'America/New_York');
  const voter = await newUser(browser, testInfo, 'Europe/Berlin');
  const users = [organizer, voter];
  try {
    const created = await createEvent(organizer.page, 'Participant rename');

    await joinAsVoter(voter.page, created.url, 'Sam');
    await toggleSlot(voter.page, 0);
    await waitForSaved(voter.page);

    // Phone and desktop layouts each have their own name row; use the one on screen.
    await voter.page.getByRole('button', { name: 'Edit', exact: true }).filter({ visible: true }).first().click();
    const nameInput = voter.page.getByPlaceholder('Your name').filter({ visible: true }).first();
    await nameInput.fill('Samira');
    const saved = voter.page.waitForResponse((r) => r.request().method() === 'PATCH' && /\/participants\/[^/]+$/.test(new URL(r.url()).pathname));
    await voter.page.getByRole('button', { name: 'Save', exact: true }).filter({ visible: true }).first().click();
    expect((await saved).status()).toBe(200);
    await expect(voter.page.getByText('Samira').filter({ visible: true }).first()).toBeVisible();

    await voter.page.reload();
    await expect(voter.page.getByText('Samira').filter({ visible: true }).first()).toBeVisible();
    const event = await fetchEvent(organizer.page, created.slug);
    expect((event.participants as Array<{ name: string }>).map((p) => p.name)).toEqual(['Samira']);
    await expectNoRawErrorText(voter.page);
    expectNoErrors(...withoutAbortedLongPoll(users));
  } finally {
    await closeAll(users);
  }
});

test('organizer link restores organizer access in a fresh browser with no cookies', async ({ browser }, testInfo) => {
  const creator = await newUser(browser, testInfo, 'UTC');
  const otherDevice = await newUser(browser, testInfo, 'Asia/Tokyo');
  const users = [creator, otherDevice];
  try {
    const created = await createEvent(creator.page, 'Restore me');
    expect(await otherDevice.context.cookies()).toEqual([]);

    // Same link the create page copies: /restore/:slug#token=...
    await otherDevice.page.goto(`/restore/${created.slug}#token=${encodeURIComponent(created.organizerToken)}`);
    await expect(otherDevice.page).toHaveURL(new RegExp(`/e/${created.slug}`));
    await expect(otherDevice.page.getByRole('heading', { name: 'Restore me' })).toBeVisible();

    // Organizer controls work on the new device: rename the event from there.
    await renameEvent(otherDevice.page, 'Restored and renamed');
    expect((await fetchEvent(creator.page, created.slug)).title).toBe('Restored and renamed');

    // A wrong token is refused with a readable message.
    await otherDevice.page.goto(`/restore/${created.slug}#token=not-the-token`);
    await expect(otherDevice.page.getByRole('heading', { name: 'Organizer link unavailable' })).toBeVisible();
    await expectNoRawErrorText(otherDevice.page);
    otherDevice.errors.splice(0, otherDevice.errors.length, ...otherDevice.errors.filter((e) => !/401/.test(e)));
    expectNoErrors(...withoutAbortedLongPoll(users));
  } finally {
    await closeAll(users);
  }
});

test('duplicate creates an organizer-owned copy that opens on another device', async ({ browser }, testInfo) => {
  const organizer = await newUser(browser, testInfo, 'Europe/Paris');
  const otherDevice = await newUser(browser, testInfo, 'America/Chicago');
  const users = [organizer, otherDevice];
  try {
    const created = await createEvent(organizer.page, 'Weekly sync');
    const source = await fetchEvent(organizer.page, created.slug);

    // The request duplicateEvent() in src/api/client.ts sends (the button is behind
    // VITE_ENABLE_DUPLICATE_POLL, off in production).
    const response = await organizer.page.request.post(`/api/events/${created.slug}/duplicate`, {
      headers: { 'Content-Type': 'application/json', 'X-Organizer-Token': created.organizerToken },
      data: {},
    });
    expect(response.status()).toBe(201);
    const copy = (await response.json()) as { slug: string; organizer_token: string; source_slug: string; event: { title: string } };
    expect(copy.source_slug).toBe(created.slug);
    expect(copy.event.title).toBe('Weekly sync (copy)');

    const copyEvent = await fetchEvent(organizer.page, copy.slug);
    expect((copyEvent.slots as unknown[]).length).toBe((source.slots as unknown[]).length);

    await otherDevice.page.goto(`/restore/${copy.slug}#token=${encodeURIComponent(copy.organizer_token)}`);
    await expect(otherDevice.page).toHaveURL(new RegExp(`/e/${copy.slug}`));
    await expect(otherDevice.page.getByRole('heading', { name: 'Weekly sync (copy)' })).toBeVisible();
    await expect(otherDevice.page.locator('#organizer-event-title')).toBeAttached();
    expectNoErrors(...withoutAbortedLongPoll(users));
  } finally {
    await closeAll(users);
  }
});

// Fixing the days after sharing: a vote on a day that stays must survive, and the added day
// is offered with the same times.
test('organizer adds a day after sharing; votes on the other days stay', async ({ browser }, testInfo) => {
  const organizer = await newUser(browser, testInfo, 'Europe/Berlin');
  const voter = await newUser(browser, testInfo, 'Europe/Berlin');
  const users = [organizer, voter];
  try {
    const created = await createEvent(organizer.page, 'Fix the days');
    await joinAsVoter(voter.page, created.url, 'Vic');
    await toggleSlot(voter.page, 0);
    await waitForSaved(voter.page);
    const before = await fetchEvent(organizer.page, created.slug);
    const voted = (before.participants as Array<{ availability: Array<{ slot_start_utc: string }> }>)[0].availability[0].slot_start_utc;

    await organizer.page.goto(created.url);
    const editor = organizer.page.getByTestId('edit-event-days');
    await editor.scrollIntoViewIfNeeded();
    await editor.getByText('Change days').click();
    const existingDays = before.one_time_dates as string[];
    let addedDay = '';
    for (let offset = 1; offset <= 31 && !addedDay; offset += 1) {
      const candidate = await localDay(organizer.page, offset);
      if (!existingDays.includes(candidate)) addedDay = candidate;
    }
    expect(addedDay).not.toBe('');
    await editor.getByLabel('Add a date').fill(addedDay);
    const saved = organizer.page.waitForResponse((r) => r.request().method() === 'PUT' && new URL(r.url()).pathname.endsWith('/days'));
    await editor.getByRole('button', { name: 'Save days' }).click();
    expect((await saved).status()).toBe(200);
    await expect(organizer.page.getByText('Days updated.')).toBeVisible();

    const after = await fetchEvent(organizer.page, created.slug);
    expect(after.one_time_dates).toEqual([...existingDays, addedDay].sort());
    expect((after.slots as unknown[]).length).toBeGreaterThan((before.slots as unknown[]).length);
    const votes = (after.participants as Array<{ availability: Array<{ slot_start_utc: string }> }>)[0].availability;
    expect(votes.map((v) => v.slot_start_utc)).toEqual([voted]);

    // The voter's vote is still there for them after a reload.
    await voter.page.reload();
    await expect(voter.page.locator(`button[data-slot-start-utc="${voted}"]`).first()).toHaveAttribute('aria-pressed', 'true');
    await expectNoRawErrorText(organizer.page);
    expectNoErrors(...withoutAbortedLongPoll(users));
  } finally {
    await closeAll(users);
  }
});
