import { describe, expect, it } from 'vitest';

import { buildGridModelFromSlots } from '../lib/timezone';
import type { EventSlot } from '../types/api';

function makeSlot(slotStartUTC: string, slotEndUTC: string): EventSlot {
  return {
    slot_start_utc: slotStartUTC,
    slot_end_utc: slotEndUTC,
    day_key: '',
    day_label: '',
    day_sort: 0,
    time_key: '',
    time_label: '',
    time_sort: 0
  };
}

describe('buildGridModelFromSlots', () => {
  it('builds day/time matrices from explicit event slots', () => {
    const model = buildGridModelFromSlots([
      {
        slot_start_utc: '2026-03-29T07:00:00Z',
        slot_end_utc: '2026-03-29T07:30:00Z',
        day_key: '2026-03-29',
        day_label: 'Sun 2026-03-29',
        day_sort: 0,
        time_key: '09:00',
        time_label: '09:00',
        time_sort: 540
      },
      {
        slot_start_utc: '2026-03-29T07:30:00Z',
        slot_end_utc: '2026-03-29T08:00:00Z',
        day_key: '2026-03-29',
        day_label: 'Sun 2026-03-29',
        day_sort: 0,
        time_key: '09:30',
        time_label: '09:30',
        time_sort: 570
      }
    ], 'Europe/Berlin');

    expect(model.days).toHaveLength(1);
    expect(model.rowTimes).toHaveLength(2);
    expect(model.cells[0].slotStartUTC).toBe('2026-03-29T07:00:00Z');
  });

  it('shifts day/time labels to participant timezone when slot crosses midnight', () => {
    const model = buildGridModelFromSlots(
      [
        {
          slot_start_utc: '2026-03-29T23:30:00Z',
          slot_end_utc: '2026-03-30T00:00:00Z',
          day_key: '2026-03-29',
          day_label: 'Sun 2026-03-29',
          day_sort: 0,
          time_key: '23:30',
          time_label: '23:30',
          time_sort: 1410
        }
      ],
      'Asia/Tokyo'
    );

    expect(model.days[0]?.key).toBe('2026-03-30');
    expect(model.rowTimes[0]?.key).toBe('08:30');
  });

  it('maps organizer late-evening UTC slot to next day for Tokyo participant', () => {
    const model = buildGridModelFromSlots(
      [makeSlot('2026-06-01T23:30:00Z', '2026-06-02T00:00:00Z')],
      'Asia/Tokyo'
    );
    expect(model.days[0]?.key).toBe('2026-06-02');
    expect(model.rowTimes[0]?.key).toBe('08:30');
  });

  it('maps same slot to previous day for US participant when needed', () => {
    const model = buildGridModelFromSlots(
      [makeSlot('2026-01-10T00:30:00Z', '2026-01-10T01:00:00Z')],
      'America/Los_Angeles'
    );
    expect(model.days[0]?.key).toBe('2026-01-09');
    expect(model.rowTimes[0]?.key).toBe('16:30');
  });

  it('handles DST spring-forward gaps in participant timezone', () => {
    const model = buildGridModelFromSlots(
      [
        makeSlot('2026-03-08T06:30:00Z', '2026-03-08T07:00:00Z'),
        makeSlot('2026-03-08T07:30:00Z', '2026-03-08T08:00:00Z')
      ],
      'America/New_York'
    );
    const rowKeys = model.rowTimes.map((row) => row.key);
    expect(rowKeys).toContain('01:30');
    expect(rowKeys).toContain('03:30');
    expect(rowKeys).not.toContain('02:30');
  });

  it('localizes day labels when a non-English locale is provided', () => {
    const slots = [makeSlot('2026-01-05T13:00:00Z', '2026-01-05T13:30:00Z')];
    const english = buildGridModelFromSlots(slots, 'America/Toronto', 'en-US');
    const chinese = buildGridModelFromSlots(slots, 'America/Toronto', 'zh-CN');
    expect(chinese.days[0]?.label).not.toBe(english.days[0]?.label);
  });
});
