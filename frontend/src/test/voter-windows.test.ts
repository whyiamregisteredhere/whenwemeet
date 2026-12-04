import { describe, expect, it } from 'vitest';
import { groupVoterWindows } from '../lib/voterWindows';

const a = { participant_id: 'a', name: 'Ann', anonymous: false };
const b = { participant_id: 'b', name: 'Bo', anonymous: false };

describe('groupVoterWindows', () => {
  it('merges back-to-back slots picked by the same people and skips empty ones', () => {
    const starts = [
      '2026-01-19T09:00:00.000Z',
      '2026-01-19T09:30:00.000Z',
      '2026-01-19T10:00:00.000Z',
      '2026-01-19T10:30:00.000Z',
      '2026-01-19T11:00:00.000Z'
    ];
    const windows = groupVoterWindows(
      starts,
      {
        [starts[0]]: [a, b],
        [starts[1]]: [b, a],
        [starts[2]]: [a],
        [starts[4]]: [a]
      },
      30
    );
    expect(windows.map((w) => [w.startUTC, w.slotCount, w.voters.length])).toEqual([
      [starts[0], 2, 2],
      [starts[2], 1, 1],
      [starts[4], 1, 1]
    ]);
  });

  it('does not merge across a gap in time, such as the next day', () => {
    const windows = groupVoterWindows(
      ['2026-01-19T17:30:00.000Z', '2026-01-20T09:00:00.000Z'],
      { '2026-01-19T17:30:00.000Z': [a], '2026-01-20T09:00:00.000Z': [a] },
      30
    );
    expect(windows).toHaveLength(2);
  });
});
