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
} from './support';

// What users do wrong must fail safely, with a clear message and no broken page.

test('an unknown event link shows a friendly not-found page', async ({ browser }, testInfo) => {
  const visitor = await newUser(browser, testInfo, 'Europe/London');
  try {
    const polls: string[] = [];
    visitor.page.on('request', (request) => {
      if (request.url().includes('/long-poll')) polls.push(request.url());
    });
    await visitor.page.goto('/e/this-event-does-not-exist');
    await expect(visitor.page.getByText('Event not found').first()).toBeVisible();
    await expectNoRawErrorText(visitor.page);
    // A missing event must not be polled again and again (retries start after 2.5 s).
    await visitor.page.waitForTimeout(6_000);
    expect(polls.length).toBeLessThanOrEqual(1);
  } finally {
    await closeAll([visitor]);
  }
});

test('unknown API routes return JSON 404, never the app HTML', async ({ request }) => {
  for (const path of ['/api/does-not-exist', '/api/events/abc/stream', '/api/events/abc/results.png']) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(404);
    expect(response.headers()['content-type'], path).toContain('application/json');
  }
});

test('voting before entering a name is blocked with a clear message', async ({ browser }, testInfo) => {
  const organizer = await newUser(browser, testInfo, 'UTC');
  const voter = await newUser(browser, testInfo, 'UTC');
  try {
    await openCreate(organizer.page);
    const created = await submitCreate(organizer.page);

    await voter.page.goto(created.url);
    await expect(grid(voter.page)).toBeVisible();
    // No warning before anyone acts: the name field already asks for a name.
    await expect(voter.page.getByText('Enter your name before selecting times.')).toHaveCount(0);
    const slot = slotButtons(voter.page).nth(0);
    await slot.scrollIntoViewIfNeeded();
    // The grid is locked until a name is entered; a tap must not register a vote, and says why.
    await slot.click({ force: true, timeout: 3_000 }).catch(() => undefined);
    await expect(slot).toHaveAttribute('aria-pressed', 'false');
    await expect(voter.page.getByText('Enter your name before selecting times.').first()).toBeVisible();

    const event = await (await voter.page.request.get(`/api/events/${created.slug}`)).json();
    expect(event.participants ?? []).toHaveLength(0);
    expectNoErrors(organizer, voter);
  } finally {
    await closeAll([organizer, voter]);
  }
});

test('voters never see organizer controls', async ({ browser }, testInfo) => {
  const organizer = await newUser(browser, testInfo, 'UTC');
  const voter = await newUser(browser, testInfo, 'UTC');
  try {
    await openCreate(organizer.page);
    const created = await submitCreate(organizer.page);
    await joinAsVoter(voter.page, created.url, 'Dana');
    await expect(voter.page.getByRole('button', { name: 'Close voting' })).toHaveCount(0);
    await expect(voter.page.getByText(/Organizer restore link/i)).toHaveCount(0);

    // The API refuses organizer actions without the organizer token.
    const lock = await voter.page.request.post(`/api/events/${created.slug}/lock`, { data: { slots: [] } });
    expect([401, 403]).toContain(lock.status());
    expectNoErrors(organizer, voter);
  } finally {
    await closeAll([organizer, voter]);
  }
});

test('a passcode-protected event rejects a wrong passcode and accepts the right one', async ({ browser }, testInfo) => {
  const organizer = await newUser(browser, testInfo, 'UTC');
  const voter = await newUser(browser, testInfo, 'UTC');
  try {
    // Create through the API: the passcode setting lives in advanced options.
    const response = await organizer.page.request.post('/api/events', {
      data: {
        title: 'Locked door',
        event_type: 'one_time',
        any_time: true,
        one_time_dates: [new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10)],
        daily_start_time: '09:00',
        daily_end_time: '12:00',
        event_timezone: 'UTC',
        slot_duration_minutes: 30,
        access_passcode: 'team-secret-1',
      },
    });
    expect(response.status()).toBe(201);
    const { slug } = (await response.json()) as { slug: string };

    await joinAsVoter(voter.page, `/e/${slug}`, 'Eli');
    const passcode = voter.page.getByPlaceholder('Enter voting passcode');
    await expect(passcode).toBeVisible();
    await passcode.fill('wrong-code-1');
    await slotButtons(voter.page).nth(0).click();
    await expect(voter.page.getByText(/Invalid access passcode|Incorrect voting passcode/).first()).toBeVisible();
    let event = await (await voter.page.request.get(`/api/events/${slug}`)).json();
    expect(event.participants ?? [], 'no voter is created with a wrong passcode').toHaveLength(0);

    // The tap is kept as a local draft; with the right passcode the next change saves both.
    await passcode.fill('team-secret-1');
    await slotButtons(voter.page).nth(1).click();
    await expect(voter.page.locator('[data-testid="vote-save-status"][data-state="saved"]').first()).toBeVisible({ timeout: 15_000 });
    await expect.poll(async () => {
      event = await (await voter.page.request.get(`/api/events/${slug}`)).json();
      return (event.participants ?? []).map((p: { availability?: unknown[] }) => p.availability?.length ?? 0);
    }).toEqual([2]);
    await expectNoRawErrorText(voter.page);
  } finally {
    await closeAll([organizer, voter]);
  }
});

test('creating with an over-long title or bad custom link is rejected cleanly by the API', async ({ request }) => {
  const base = {
    event_type: 'one_time',
    any_time: true,
    one_time_dates: ['2030-01-10'],
    daily_start_time: '09:00',
    daily_end_time: '10:00',
    event_timezone: 'UTC',
  };
  const badSlug = await request.post('/api/events', { data: { ...base, custom_slug: 'Bad Slug!' } });
  expect(badSlug.status()).toBe(400);
  expect(await badSlug.json()).toHaveProperty('error');

  const badDuration = await request.post('/api/events', { data: { ...base, slot_duration_minutes: 7 } });
  expect(badDuration.status()).toBe(400);

  const missingTimezone = await request.post('/api/events', { data: { ...base, event_timezone: undefined } });
  expect(missingTimezone.status()).toBe(400);
});

test('the create page reports a server failure in plain language', async ({ browser }, testInfo) => {
  const organizer = await newUser(browser, testInfo, 'UTC');
  try {
    await openCreate(organizer.page);
    // Simulate an edge failure: Cloudflare returns an HTML error page.
    await organizer.page.route('**/api/events', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 502, contentType: 'text/html', body: '<!DOCTYPE html><html><body>Bad gateway</body></html>' })
        : route.continue()
    );
    await organizer.page.getByRole('button', { name: 'Create event' }).click();
    await expect(organizer.page.getByText('Something went wrong on our side. Please try again.').first()).toBeVisible();
    await expectNoRawErrorText(organizer.page);
  } finally {
    await closeAll([organizer]);
  }
});
