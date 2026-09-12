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

  it('handles DST fall-back producing duplicate local times in participant timezone', () => {
    // US fall-back 2026: Nov 1, clocks go from 02:00 EDT back to 01:00 EST.
    // Two UTC slots that map to the same local hour (01:00) in New York:
    // 05:00 UTC = 01:00 EDT (before fall-back), 06:00 UTC = 01:00 EST (after fall-back)
    const model = buildGridModelFromSlots(
      [
        makeSlot('2026-11-01T05:00:00Z', '2026-11-01T05:30:00Z'),
        makeSlot('2026-11-01T06:00:00Z', '2026-11-01T06:30:00Z')
      ],
      'America/New_York'
    );
    // Both slots should be present (not collapsed) — the grid should have 2 rows.
    expect(model.cells).toHaveLength(2);
    expect(model.cells[0].slotStartUTC).toBe('2026-11-01T05:00:00Z');
    expect(model.cells[1].slotStartUTC).toBe('2026-11-01T06:00:00Z');
  });

  it('handles DST fall-back in Europe/Berlin (October)', () => {
    // Berlin fall-back 2026: Oct 25, clocks go from 03:00 CEST back to 02:00 CET.
    // Pre-transition slot: 00:30 UTC = 02:30 CEST, post-transition slot: 01:30 UTC = 02:30 CET
    const model = buildGridModelFromSlots(
      [
        makeSlot('2026-10-25T00:30:00Z', '2026-10-25T01:00:00Z'),
        makeSlot('2026-10-25T01:30:00Z', '2026-10-25T02:00:00Z')
      ],
      'Europe/Berlin'
    );
    expect(model.cells).toHaveLength(2);
    expect(model.cells[0].slotStartUTC).toBe('2026-10-25T00:30:00Z');
    expect(model.cells[1].slotStartUTC).toBe('2026-10-25T01:30:00Z');
  });

  it('handles half-hour timezone offset (Asia/Kolkata +5:30)', () => {
    // 03:30 UTC = 09:00 IST
    const model = buildGridModelFromSlots(
      [makeSlot('2026-06-01T03:30:00Z', '2026-06-01T04:00:00Z')],
      'Asia/Kolkata'
    );
    expect(model.rowTimes[0]?.key).toBe('09:00');
  });

  it('handles 45-minute timezone offset (Pacific/Chatham +12:45)', () => {
    // In July (CHAST, UTC+12:45): 20:15 UTC Jun 30 = 09:00 CHAST Jul 1
    const model = buildGridModelFromSlots(
      [makeSlot('2026-06-30T20:15:00Z', '2026-06-30T20:45:00Z')],
      'Pacific/Chatham'
    );
    expect(model.rowTimes[0]?.key).toBe('09:00');
    expect(model.days[0]?.key).toBe('2026-07-01');
  });

  it('localizes day labels when a non-English locale is provided', () => {
    const slots = [makeSlot('2026-01-05T13:00:00Z', '2026-01-05T13:30:00Z')];
    const english = buildGridModelFromSlots(slots, 'America/Toronto', 'en-US');
    const chinese = buildGridModelFromSlots(slots, 'America/Toronto', 'zh-CN');
    expect(chinese.days[0]?.label).not.toBe(english.days[0]?.label);
  });

  it('shows recurring slots as weekdays instead of concrete reference dates', () => {
    const model = buildGridModelFromSlots(
      [
        {
          slot_start_utc: '2026-01-05T14:00:00Z',
          slot_end_utc: '2026-01-05T14:30:00Z',
          day_key: '1',
          day_label: 'Monday',
          day_sort: 1,
          time_key: '09:00',
          time_label: '09:00',
          time_sort: 540
        }
      ],
      'America/Toronto',
      'en-US',
      'recurring'
    );

    expect(model.days[0]?.key).toBe('1');
    expect(model.days[0]?.label).toBe('Monday');
    expect(model.days[0]?.label).not.toContain('Jan');
    expect(model.days[0]?.label).not.toContain('5');
  });

  it('shifts recurring weekday labels for participant timezone without exposing dates', () => {
    const model = buildGridModelFromSlots(
      [
        {
          slot_start_utc: '2026-01-06T04:30:00Z',
          slot_end_utc: '2026-01-06T05:00:00Z',
          day_key: '1',
          day_label: 'Monday',
          day_sort: 1,
          time_key: '23:30',
          time_label: '23:30',
          time_sort: 1410
        }
      ],
      'Asia/Tokyo',
      'en-US',
      'recurring'
    );

    expect(model.days[0]?.label).toBe('Tuesday');
    expect(model.days[0]?.label).not.toContain('Jan');
    expect(model.rowTimes[0]?.key).toBe('13:30');
  });
});
