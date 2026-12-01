import test from 'node:test';
import assert from 'node:assert/strict';

import { buildDateTimeUTC } from '../api/_utils.js';

// Wall-clock time in the event timezone -> UTC instant stored for the slot.
const CASES = [
  // Offsets beyond +12h were a day off before (the old code wrapped them to negative).
  ['2026-12-01', 8 * 60, 'Pacific/Auckland', '2026-11-30T19:00:00.000Z'],
  ['2026-12-01', 8 * 60, 'Pacific/Kiritimati', '2026-11-30T18:00:00.000Z'],
  ['2026-12-01', 8 * 60, 'Pacific/Chatham', '2026-11-30T18:15:00.000Z'],
  ['2026-12-01', 8 * 60, 'Pacific/Tongatapu', '2026-11-30T19:00:00.000Z'],
  ['2026-12-01', 8 * 60, 'Asia/Tokyo', '2026-11-30T23:00:00.000Z'],
  ['2026-06-01', 0, 'Asia/Kolkata', '2026-05-31T18:30:00.000Z'],
  ['2026-12-01', 8 * 60, 'Europe/Berlin', '2026-12-01T07:00:00.000Z'],
  ['2026-12-01', 8 * 60, 'UTC', '2026-12-01T08:00:00.000Z'],
  ['2026-12-01', 8 * 60, 'America/Toronto', '2026-12-01T13:00:00.000Z'],
  ['2026-12-01', 23 * 60 + 30, 'Pacific/Honolulu', '2026-12-02T09:30:00.000Z'],
  ['2026-12-01', 8 * 60, 'Pacific/Pago_Pago', '2026-12-01T19:00:00.000Z'],
  // DST: ambiguous fall-back hour resolves to the first occurrence; spring-forward gap moves forward.
  ['2026-11-01', 90, 'America/New_York', '2026-11-01T05:30:00.000Z'],
  ['2026-03-08', 150, 'America/New_York', '2026-03-08T07:30:00.000Z'],
  ['2026-03-29', 150, 'Europe/Berlin', '2026-03-29T01:30:00.000Z'],
];

for (const [day, minutes, timezone, expected] of CASES) {
  test(`buildDateTimeUTC ${timezone} ${day} +${minutes}m`, () => {
    assert.equal(buildDateTimeUTC(day, minutes, timezone), expected);
  });
}

test('buildDateTimeUTC falls back to UTC for an unknown timezone', () => {
  assert.equal(buildDateTimeUTC('2026-12-01', 60, 'Mars/Olympus'), '2026-12-01T01:00:00.000Z');
});
