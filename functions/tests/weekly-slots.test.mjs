import test from 'node:test';
import assert from 'node:assert/strict';

import { generateAnyTimeSlots, nextWeekdayDates, proposedSlotsToDbSlots } from '../api/_utils.js';

// Sat 2026-12-05 23:30 in New York = Sun 2026-12-06 04:30 UTC = Sun 06:30 in Kyiv.
const NOW = Date.parse('2026-12-06T04:30:00Z');
const weekday = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();

test('nextWeekdayDates counts the week from today in the event timezone', () => {
  const kyiv = nextWeekdayDates('Europe/Kyiv', NOW);
  assert.equal(kyiv.get(0), '2026-12-06'); // already Sunday in Kyiv
  assert.equal(kyiv.get(1), '2026-12-07');
  const newYork = nextWeekdayDates('America/New_York', NOW);
  assert.equal(newYork.get(6), '2026-12-05'); // still Saturday in New York
  assert.equal(newYork.get(1), '2026-12-07');
  for (const [dow, date] of kyiv) assert.equal(weekday(date), dow);
  assert.equal(kyiv.size, 7);
});

test('an any-time weekly poll stores one occurrence of each weekday', () => {
  const slots = generateAnyTimeSlots([], [1, 2, 3, 4, 5], '08:00', '20:00', 'Europe/London', 30, NOW);
  const days = [...new Set(slots.map((s) => s.slot_start_utc.slice(0, 10)))];
  assert.deepEqual(days, ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']);
  assert.equal(slots.length, 5 * 24);
  assert.deepEqual(days.map(weekday), [1, 2, 3, 4, 5]);
});

test('picked weekly times land on the picked weekday in the event timezone', () => {
  const slots = proposedSlotsToDbSlots(
    [{ weekday: 1, time: '21:00' }, { weekday: 4, time: '21:00' }],
    'Europe/Kyiv', 30, 'recurring', NOW,
  );
  // Monday and Thursday 21:00 Kyiv (UTC+2) = 19:00 UTC on the same dates.
  assert.deepEqual(slots.map((s) => s.slot_start_utc), ['2026-12-07T19:00:00.000Z', '2026-12-10T19:00:00.000Z']);
});
