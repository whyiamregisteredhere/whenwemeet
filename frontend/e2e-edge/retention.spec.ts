import { expect, test } from '@playwright/test';

import { closeAll, expectNoRawErrorText, newUser } from './support';

// Privacy promise: one-time events are deleted 14 days after their last date, with their
// votes and names. Opening such a link must find nothing, and the data must be gone.

const dayOffset = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

async function createOneTime(request: import('@playwright/test').APIRequestContext, lastDate: string) {
  const response = await request.post('/api/events', {
    data: {
      title: 'Old dinner',
      event_type: 'one_time',
      any_time: true,
      one_time_dates: [lastDate],
      daily_start_time: '18:00',
      daily_end_time: '19:00',
      event_timezone: 'UTC',
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as { slug: string; event: { expires_at?: string } };
}

test('an event past its retention date is deleted when opened', async ({ browser, request }, testInfo) => {
  const expired = await createOneTime(request, dayOffset(-16));
  const kept = await createOneTime(request, dayOffset(-10));

  // The expired poll may already be gone: any create runs the cleanup in the background.
  expect((await request.get(`/api/events/${kept.slug}`)).status(), 'within 14 days of the last date').toBe(200);
  expect((await request.get(`/api/events/${expired.slug}`)).status(), 'past retention').toBe(404);
  expect((await request.get(`/api/events/${expired.slug}`)).status(), 'stays gone').toBe(404);
  expect((await request.post(`/api/events/${expired.slug}/participants`, { data: { name: 'Ben', timezone: 'UTC' } })).status()).toBe(404);

  const visitor = await newUser(browser, testInfo, 'UTC');
  try {
    await visitor.page.goto(`/e/${expired.slug}`);
    await expect(visitor.page.getByText('Event not found').first()).toBeVisible();
    await expectNoRawErrorText(visitor.page);
  } finally {
    await closeAll([visitor]);
  }
});

test('the API reports the real deletion date', async ({ request }) => {
  const lastDate = dayOffset(3);
  const created = await createOneTime(request, lastDate);
  const view = await (await request.get(`/api/events/${created.slug}`)).json();
  const expected = new Date(Date.parse(`${lastDate}T00:00:00Z`) + 15 * 86_400_000).toISOString();
  expect(view.expires_at).toBe(expected);
});
