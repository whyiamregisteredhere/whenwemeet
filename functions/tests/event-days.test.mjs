import test from 'node:test';
import assert from 'node:assert/strict';

import { onRequest as createEvent } from '../api/events.js';
import { onRequest as eventHandler } from '../api/events/[slug].js';
import { onRequest as daysHandler, planDays } from '../api/events/[slug]/days.js';
import { onRequest as joinHandler } from '../api/events/[slug]/participants.js';
import { onRequest as availabilityHandler } from '../api/events/[slug]/participants/[participant_id]/availability.js';
import { onRequest as lockHandler } from '../api/events/[slug]/lock.js';
import { nextWeekdayDates } from '../api/_utils.js';
import { eventRevision } from '../api/events/[slug]/long-poll.js';
import { createEnv, createJsonRequest, readJson } from './_workerTestUtils.mjs';
import { SqliteD1, hasSqlite } from './_sqliteD1.mjs';

const skip = !hasSqlite() && 'sqlite3 CLI not installed';
const ip = { 'CF-Connecting-IP': '198.51.100.90' };

async function setup(eventBody) {
  const env = createEnv({ DB: new SqliteD1() });
  const created = await readJson(await createEvent({
    request: createJsonRequest('https://whenwemeet.io/api/events', 'POST', {
      title: 'Days', event_timezone: 'Europe/Berlin', slot_duration_minutes: 60,
      any_time: true, daily_start_time: '09:00', daily_end_time: '11:00', ...eventBody,
    }, { headers: ip }),
    env, params: {}, waitUntil: () => {},
  }));
  const { slug, organizer_token: token } = created;
  const call = (handler, url, method, body, headers = {}, params = {}) => handler({
    request: createJsonRequest(`https://whenwemeet.io/api/events/${slug}${url}`, method, body, { headers: { ...ip, ...headers } }),
    env, params: { slug, ...params }, waitUntil: () => {},
  });
  const setDays = (body, headers = { 'X-Organizer-Token': token }) => call(daysHandler, '/days', 'PUT', body, headers);
  const view = async () => readJson(await call(eventHandler, '', 'GET', undefined, { 'X-Organizer-Token': token }));
  const vote = async (starts) => {
    const joined = await readJson(await call(joinHandler, '/participants', 'POST', { name: 'Ann', timezone: 'Europe/Berlin' }));
    const { id, edit_token: editToken } = joined;
    const saved = await call(availabilityHandler, `/participants/${id}/availability`, 'PUT',
      { slot_start_utc: starts },
      { 'X-Participant-Id': id, 'X-Edit-Token': editToken }, { participant_id: id });
    assert.equal(saved.status, 200, JSON.stringify(await readJson(saved.clone())));
  };
  return { env, slug, token, setDays, view, vote, call, created };
}

test('moving a one-time poll to other dates keeps votes on days that stay', { skip }, async () => {
  const { setDays, view, vote } = await setup({ event_type: 'one_time', one_time_dates: ['2027-06-15', '2027-06-16'] });
  const before = await view();
  const kept = before.slots.find((s) => s.day_key === '2027-06-15').slot_start_utc;
  const dropped = before.slots.find((s) => s.day_key === '2027-06-16').slot_start_utc;
  await vote([kept, dropped]);

  const response = await setDays({ one_time_dates: ['2027-06-17', '2027-06-15'] });
  assert.equal(response.status, 200);
  assert.deepEqual((await readJson(response)).one_time_dates, ['2027-06-15', '2027-06-17']);

  const after = await view();
  assert.deepEqual([...new Set(after.slots.map((s) => s.day_key))], ['2027-06-15', '2027-06-17']);
  assert.deepEqual(after.slots.filter((s) => s.day_key === '2027-06-17').map((s) => s.slot_start_utc),
    ['2027-06-17T07:00:00.000Z', '2027-06-17T08:00:00.000Z'], 'same times of day, in Berlin summer time');
  assert.deepEqual(after.one_time_dates, ['2027-06-15', '2027-06-17']);
  assert.equal(after.end_date, '2027-06-17');
  const votes = after.participants[0].availability.map((a) => a.slot_start_utc);
  assert.deepEqual(votes, [kept], 'the vote on the removed day is gone, the other one stays');
});

test('a weekly poll can swap weekdays, ordered like a new weekly poll', { skip }, async () => {
  const { setDays, view } = await setup({ event_type: 'recurring', recurring_weekdays: [1, 3] });
  const response = await setDays({ recurring_weekdays: [5, 1] });
  assert.equal(response.status, 200);
  const after = await view();
  const next = nextWeekdayDates('Europe/Berlin');
  const expectedOrder = [1, 5].sort((a, b) => next.get(a).localeCompare(next.get(b)));
  const weekdays = [...new Set(after.slots.map((s) => new Date(s.slot_start_utc).getUTCDay()))];
  assert.deepEqual(weekdays, expectedOrder);
  const firstOfDay = (dow) => after.slots.find((s) => new Date(s.slot_start_utc).getUTCDay() === dow);
  assert.equal(firstOfDay(1).day_sort < firstOfDay(5).day_sort, next.get(1) < next.get(5));
  assert.deepEqual(after.recurring_weekdays, expectedOrder);
});

test('sending the same days writes nothing', { skip }, async () => {
  const { setDays, env } = await setup({ event_type: 'one_time', one_time_dates: ['2027-06-15'] });
  const before = await env.DB.prepare('SELECT rowid, * FROM event_slots ORDER BY rowid').all();
  const response = await setDays({ one_time_dates: ['2027-06-15'] });
  assert.equal(response.status, 200);
  const after = await env.DB.prepare('SELECT rowid, * FROM event_slots ORDER BY rowid').all();
  assert.deepEqual(after.results, before.results);
});

test('only the organizer can change days, and not after the time is final', { skip }, async () => {
  const { setDays, view, call, token } = await setup({ event_type: 'one_time', one_time_dates: ['2027-06-15'] });
  assert.equal((await setDays({ one_time_dates: ['2027-06-16'] }, {})).status, 401);
  assert.equal((await setDays({ one_time_dates: ['2027-06-16'] }, { 'X-Organizer-Token': 'nope' })).status, 401);

  const start = (await view()).slots[0].slot_start_utc;
  const locked = await call(lockHandler, '/lock', 'POST', { slot_start_utc_list: [start] }, { 'X-Organizer-Token': token });
  assert.equal(locked.status, 200);
  assert.equal((await setDays({ one_time_dates: ['2027-06-16'] })).status, 409);
});

test('bad day lists are refused', { skip }, async () => {
  const { setDays } = await setup({ event_type: 'one_time', one_time_dates: ['2027-06-15'] });
  for (const body of [{}, { one_time_dates: [] }, { one_time_dates: ['15/06/2027'] }, { one_time_dates: ['2020-01-01'] }]) {
    assert.equal((await setDays(body)).status, 400, JSON.stringify(body));
  }
});

test('changing the days wakes up open pages', { skip }, async () => {
  const { setDays, env, created } = await setup({ event_type: 'one_time', one_time_dates: ['2027-06-15'] });
  const before = await eventRevision(env, created.id);
  await setDays({ one_time_dates: ['2027-06-16'] });
  assert.notEqual(await eventRevision(env, created.id), before);
});

test('planDays gives added days the times the poll already has, even custom ones', () => {
  const event = { event_type: 'one_time', event_timezone: 'UTC', slot_duration_minutes: 30 };
  const slots = [
    { id: 'a', slot_start_utc: '2027-06-15T09:00:00.000Z', day_key: '2027-06-15', day_sort: 0, time_key: '09:00', time_label: '9:00 – 9:30', time_sort: 540 },
    { id: 'b', slot_start_utc: '2027-06-15T18:30:00.000Z', day_key: '2027-06-15', day_sort: 0, time_key: '18:30', time_label: '18:30 – 19:00', time_sort: 1110 },
  ];
  const plan = planDays(event, slots, ['2027-06-14', '2027-06-15'], Date.parse('2027-06-01T00:00:00Z'));
  assert.deepEqual(plan.added.map((s) => s.slot_start_utc), ['2027-06-14T09:00:00.000Z', '2027-06-14T18:30:00.000Z']);
  assert.deepEqual(plan.resorted, [{ id: 'a', day_sort: 1 }, { id: 'b', day_sort: 1 }], 'the new earlier date goes first');
  assert.equal(plan.removed.length, 0);
});

test('a voter whose page still shows a removed day saves the rest of their answers', { skip }, async () => {
  const { setDays, view, call } = await setup({ event_type: 'one_time', one_time_dates: ['2027-06-15', '2027-06-16'] });
  const before = await view();
  const kept = before.slots.find((s) => s.day_key === '2027-06-15').slot_start_utc;
  const removed = before.slots.find((s) => s.day_key === '2027-06-16').slot_start_utc;
  const joined = await readJson(await call(joinHandler, '/participants', 'POST', { name: 'Late', timezone: 'Europe/Berlin' }));
  await setDays({ one_time_dates: ['2027-06-15'] });

  const saved = await call(availabilityHandler, `/participants/${joined.id}/availability`, 'PUT',
    { slot_start_utc: [kept, removed] },
    { 'X-Participant-Id': joined.id, 'X-Edit-Token': joined.edit_token }, { participant_id: joined.id });
  assert.equal(saved.status, 200);
  assert.deepEqual((await readJson(saved)).my_availability, [kept]);
});

test('an old weekly poll with four copies of each weekday keeps its votes when days change', { skip }, async () => {
  const { env, setDays, view, vote, created } = await setup({ event_type: 'recurring', recurring_weekdays: [1, 3] });
  // Weekly polls made before the one-occurrence fix stored each weekday four weeks in a row.
  const { results: original } = await env.DB.prepare('SELECT * FROM event_slots WHERE event_id = ?').bind(created.id).all();
  for (const week of [1, 2, 3]) {
    for (const s of original) {
      const shift = (iso) => new Date(Date.parse(iso) + week * 7 * 86_400_000).toISOString();
      await env.DB.prepare(`INSERT INTO event_slots (id, event_id, slot_start_utc, slot_end_utc, day_key, day_label, day_sort, time_key, time_label, time_sort)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(`${s.id}-w${week}`, created.id, shift(s.slot_start_utc), shift(s.slot_end_utc),
        s.day_key, s.day_label, s.day_sort + week * 2, s.time_key, s.time_label, s.time_sort).run();
    }
  }
  const before = await view();
  assert.equal(before.slots.length, original.length * 4);
  const monday = before.slots.filter((s) => new Date(s.slot_start_utc).getUTCDay() === 1).at(-1).slot_start_utc;
  await vote([monday]);

  assert.equal((await setDays({ recurring_weekdays: [1, 5] })).status, 200);
  const after = await view();
  const count = (dow) => after.slots.filter((s) => new Date(s.slot_start_utc).getUTCDay() === dow).length;
  assert.equal(count(3), 0, 'Wednesday is gone in every week');
  assert.equal(count(1), original.length * 4 / 2, 'all four Mondays stay');
  assert.equal(count(5), original.length / 2, 'Friday is added once, like a new weekly poll');
  assert.deepEqual(after.participants[0].availability.map((a) => a.slot_start_utc), [monday]);
});
