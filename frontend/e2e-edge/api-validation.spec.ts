import { expect, test, type APIRequestContext } from '@playwright/test';

// Invalid input must be refused with a 4xx and a JSON message; it must never create a broken
// poll or crash with an HTML 500. These are the exact cases an adversarial probe found.
// API-only, so it runs once (desktop project) rather than on every device.

test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-chrome', 'API checks run once');
});

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const base = {
  title: 'Probe',
  event_type: 'one_time',
  any_time: true,
  one_time_dates: [day(10)],
  daily_start_time: '09:00',
  daily_end_time: '12:00',
  event_timezone: 'UTC',
  slot_duration_minutes: 30,
};

async function expectRejected(request: APIRequestContext, path: string, data: unknown, method = 'POST', headers = {}) {
  const response = await request.fetch(path, { method, data, headers });
  expect(response.status(), JSON.stringify(data).slice(0, 120)).toBeGreaterThanOrEqual(400);
  expect(response.status()).toBeLessThan(500);
  expect(response.headers()['content-type']).toContain('application/json');
  expect(typeof (await response.json()).error).toBe('string');
}

test('create rejects every invalid configuration the probe found', async ({ request }) => {
  const cases: Record<string, Record<string, unknown>> = {
    'end before start': { daily_start_time: '20:00', daily_end_time: '08:00' },
    'start equals end': { daily_start_time: '09:00', daily_end_time: '09:00' },
    'unknown timezone': { event_timezone: 'Mars/Olympus' },
    'invalid date': { one_time_dates: ['2030-13-45'] },
    'past dates only': { one_time_dates: ['2020-01-01'] },
    'no dates': { one_time_dates: [] },
    'too many dates': { one_time_dates: Array.from({ length: 366 }, (_, i) => day(10 + i)) },
    'too many slots': {
      one_time_dates: Array.from({ length: 60 }, (_, i) => day(10 + i)),
      daily_start_time: '00:00', daily_end_time: '24:00', slot_duration_minutes: 15,
    },
    'slot duration 0': { slot_duration_minutes: 0 },
    'slot longer than window': { slot_duration_minutes: 600 },
    'bad time format': { daily_start_time: '25:99' },
    'bogus event type': { event_type: 'bogus' },
    'weekday out of range': { event_type: 'recurring', one_time_dates: undefined, recurring_weekdays: [9, -1] },
    'recurring without weekdays': { event_type: 'recurring', one_time_dates: undefined, recurring_weekdays: [] },
    'javascript image url': { background_image_data_url: 'javascript:alert(1)' },
    'malformed proposed slots': { any_time: false, proposed_slots: [{ date: 'x', time: 'y' }] },
    'dates as a string': { one_time_dates: day(10) },
  };
  for (const [name, patch] of Object.entries(cases)) {
    await test.step(name, () => expectRejected(request, '/api/events', { ...base, ...patch }));
  }
});

test('duplicate dates are merged instead of crashing', async ({ request }) => {
  const response = await request.post('/api/events', { data: { ...base, one_time_dates: [day(10), day(10)] } });
  expect(response.status()).toBe(201);
  const { slug } = await response.json();
  const view = await (await request.get(`/api/events/${slug}`)).json();
  expect(view.slots).toHaveLength(6);
  expect(view.one_time_dates).toEqual([day(10)]);
});

test('votes and joins reject or drop what does not belong to the event', async ({ request }) => {
  const created = await (await request.post('/api/events', { data: base })).json();
  const view = await (await request.get(`/api/events/${created.slug}`)).json();
  const slots: string[] = view.slots.map((s: { slot_start_utc: string }) => s.slot_start_utc);

  await expectRejected(request, `/api/events/${created.slug}/participants`, { name: 'tz', timezone: 'Nowhere/Land' });

  const joined = await (await request.post(`/api/events/${created.slug}/participants`, { data: { name: 'Ann', timezone: 'UTC' } })).json();
  const headers = { 'X-Participant-Id': joined.id, 'X-Edit-Token': joined.edit_token };
  const path = `/api/events/${created.slug}/participants/${joined.id}/availability`;

  await expectRejected(request, path, { timezone: 'UTC', slot_start_utc: [slots[0]], cannot_make_slot_start_utc: [slots[0]] }, 'PUT', headers);
  await expectRejected(request, path, { timezone: 'UTC', slot_start_utc: [], if_needed_slot_start_utc: [slots[1]] }, 'PUT', headers);
  // Times outside the event are dropped, never stored: a voter whose page predates an
  // organizer's day change still saves the rest of their answers.
  for (const data of [
    { timezone: 'UTC', slot_start_utc: ['1999-01-01T00:00:00.000Z'] },
    { timezone: 'UTC', availability: [{ slot_start_utc: '2031-01-01T00:00:00Z', slot_end_utc: '2031-01-01T00:30:00Z', vote_type: 'available' }] },
  ]) {
    const ignored = await request.put(path, { data, headers });
    expect(ignored.status()).toBe(200);
    expect((await ignored.json()).my_availability).toEqual([]);
  }

  const ok = await request.put(path, { data: { timezone: 'UTC', slot_start_utc: [slots[0]] }, headers });
  expect(ok.status()).toBe(200);
});

test('groups endpoints are gone', async ({ request }) => {
  expect((await request.post('/api/groups', { data: { name: 'g' } })).status()).toBe(404);
  expect((await request.post('/api/groups/any/events', { data: base })).status()).toBe(404);
});
