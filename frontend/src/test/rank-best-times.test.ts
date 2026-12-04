import { describe, expect, it } from 'vitest';

import { rankBestTimes } from '../pages/eventPageUtils';

const at = (hhmm: string, day = '2027-01-11') => `${day}T${hhmm}:00.000Z`;
const slot = (start: string, available: number, ifNeeded = 0, cannotMake = 0) => ({ slotStartUTC: start, available, ifNeeded, cannotMake });

describe('rankBestTimes', () => {
  const people = [
    { id: 'a', name: 'Alice', availability: [at('10:00'), at('10:30'), at('11:00'), at('15:00')].map((s) => ({ slot_start_utc: s, vote_type: 'available' })) },
    { id: 'b', name: 'Bob', availability: [at('10:00'), at('10:30'), at('11:00')].map((s) => ({ slot_start_utc: s, vote_type: 'available' })) },
    { id: 'c', name: 'Chen', availability: [{ slot_start_utc: at('15:00'), vote_type: 'available' }, { slot_start_utc: at('10:00'), vote_type: 'cannot_make' }] },
  ];

  it('merges neighbouring slots with the same voters into one window', () => {
    const ranked = rankBestTimes(
      [slot(at('10:00'), 2, 0, 1), slot(at('10:30'), 2), slot(at('11:00'), 2), slot(at('15:00'), 2)],
      people,
      30,
    );
    // 10:00 differs (Chen said cannot), 10:30-11:30 is one window, 15:00 is separate.
    expect(ranked.map((w) => [w.startUTC, w.endUTC, w.slotStarts.length])).toEqual([
      [at('10:30'), at('11:30'), 2],
      [at('15:00'), at('15:30'), 1],
      [at('10:00'), at('10:30'), 1],
    ]);
    expect(ranked[0].missing).toEqual(['Chen']);
    expect(ranked[1].missing).toEqual(['Bob']);
  });

  it('never merges across a gap and skips slots nobody can make', () => {
    const ranked = rankBestTimes([slot(at('09:00'), 0), slot(at('10:00'), 1), slot(at('11:00'), 1)], [], 30);
    expect(ranked.map((w) => w.startUTC)).toEqual([at('10:00'), at('11:00')]);
    expect(ranked[0].missing).toEqual([]);
  });
});
