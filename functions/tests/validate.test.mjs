import test from 'node:test';
import assert from 'node:assert/strict';

import { LIMITS, checkGeneratedSlots, isValidDay, isValidTimezone, validateCreateEvent } from '../api/_validate.js';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const base = {
  title: 'Dinner',
  event_type: 'one_time',
  event_timezone: 'Europe/Berlin',
  any_time: true,
  one_time_dates: ['2026-12-10'],
  daily_start_time: '18:00',
  daily_end_time: '22:00',
  slot_duration_minutes: 30,
};
const check = (patch) => validateCreateEvent({ ...base, ...patch }, NOW);

test('accepts a normal one-time event and normalizes it', () => {
  const result = check({ one_time_dates: ['2026-12-11', '2026-12-10', '2026-12-10'] });
  assert.equal(result.error, undefined);
  assert.deepEqual(result.value.oneTimeDates, ['2026-12-10', '2026-12-11']);
  assert.equal(result.value.startDate, '2026-12-10');
  assert.equal(result.value.endDate, '2026-12-11');
});

test('accepts 30 selected dates and rejects 31', () => {
  const dates = Array.from({ length: 31 }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10));
  const base = { event_type: 'one_time', event_timezone: 'UTC', any_time: true, one_time_dates: dates.slice(0, 30), daily_start_time: '09:00', daily_end_time: '10:00' };
  assert.equal(validateCreateEvent(base).error, undefined);
  assert.match(validateCreateEvent({ ...base, one_time_dates: dates }).error, /max 30/);
});

test('accepts recurring weekdays and template-style weekday slots', () => {
  assert.equal(check({ event_type: 'recurring', one_time_dates: undefined, recurring_weekdays: [1, 3, 3] }).value.weekdays.join(), '1,3');
  const templ = check({ any_time: false, proposed_slots: [{ weekday: 5, time: '19:00' }] });
  assert.equal(templ.error, undefined);
});

const rejected = {
  'unknown timezone': { event_timezone: 'Mars/Olympus' },
  'missing timezone': { event_timezone: undefined },
  'bogus event type': { event_type: 'party' },
  'end before start': { daily_start_time: '20:00', daily_end_time: '08:00' },
  'start equals end': { daily_start_time: '09:00', daily_end_time: '09:00' },
  'window shorter than a slot': { daily_start_time: '09:00', daily_end_time: '09:15', slot_duration_minutes: 30 },
  'bad time format': { daily_start_time: '25:99' },
  'invalid calendar date': { one_time_dates: ['2026-13-45'] },
  'dates not a list': { one_time_dates: '2026-12-10' },
  'no dates': { one_time_dates: [] },
  'only past dates': { one_time_dates: ['2020-01-01'] },
  'too many dates': { one_time_dates: Array.from({ length: LIMITS.MAX_DATES + 1 }, (_, i) => new Date(Date.UTC(2027, 0, 1) + i * 864e5).toISOString().slice(0, 10)) },
  'zero slot duration': { slot_duration_minutes: 0 },
  'odd slot duration': { slot_duration_minutes: 7 },
  'weekday out of range': { event_type: 'recurring', one_time_dates: undefined, recurring_weekdays: [9] },
  'recurring without weekdays': { event_type: 'recurring', one_time_dates: undefined, recurring_weekdays: [] },
  'title not text': { title: { a: 1 } },
  'title too long': { title: 'x'.repeat(201) },
  'javascript image url': { background_image_data_url: 'javascript:alert(1)' },
  'malformed proposed slot': { any_time: false, proposed_slots: [{ date: 'x', time: 'y' }] },
};
for (const [name, patch] of Object.entries(rejected)) {
  test(`rejects: ${name}`, () => {
    const result = check(patch);
    assert.ok(result.error, `expected an error for ${name}`);
  });
}

test('yesterday is still allowed (timezones behind the server)', () => {
  assert.equal(check({ one_time_dates: ['2026-11-30'] }).error, undefined);
});

test('generated slots are de-duplicated and bounded', () => {
  const slot = (start) => ({ slot_start_utc: start });
  assert.equal(checkGeneratedSlots([slot('a'), slot('a'), slot('b')]).value.length, 2);
  assert.ok(checkGeneratedSlots([]).error);
  assert.ok(checkGeneratedSlots(Array.from({ length: LIMITS.MAX_SLOTS + 1 }, (_, i) => slot(String(i)))).error);
});

test('helpers', () => {
  assert.equal(isValidDay('2026-02-29'), false);
  assert.equal(isValidDay('2028-02-29'), true);
  assert.equal(isValidTimezone('Pacific/Chatham'), true);
  assert.equal(isValidTimezone('Nowhere/Land'), false);
});
