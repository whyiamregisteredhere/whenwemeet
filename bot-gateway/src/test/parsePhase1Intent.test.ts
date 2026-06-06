import { describe, expect, it } from 'vitest';
import { parsePhase1Intent, listMissingFields } from '../domain/parsePhase1Intent.js';

describe('parsePhase1Intent', () => {
  it('extracts next week and evening window', () => {
    const parsed = parsePhase1Intent('create a vote next week evening', new Date('2026-06-06T12:00:00Z'));
    expect(parsed.oneTimeDates).toHaveLength(7);
    expect(parsed.dailyStartTime).toBe('18:00');
    expect(parsed.dailyEndTime).toBe('21:00');
    expect(parsed.eventType).toBe('one_time');
  });

  it('extracts timezone and duration', () => {
    const parsed = parsePhase1Intent('America/Toronto for 90 minutes');
    expect(parsed.timezone).toBe('America/Toronto');
    expect(parsed.durationMinutes).toBe(90);
  });

  it('extracts recurring weekdays', () => {
    const parsed = parsePhase1Intent('every Tuesday evening');
    expect(parsed.eventType).toBe('recurring');
    expect(parsed.recurringWeekdays).toEqual([2]);
  });

  it('lists recurring weekdays as required for recurring events', () => {
    const missing = listMissingFields({ eventType: 'recurring', timezone: 'America/Toronto', durationMinutes: 60, timeMode: 'any_time', dailyStartTime: '18:00', dailyEndTime: '21:00' });
    expect(missing).toEqual(['recurring_weekdays']);
  });

  it('lists missing fields in strict order', () => {
    const missing = listMissingFields({ eventType: 'one_time' });
    expect(missing).toEqual(['timezone', 'dates', 'duration', 'time_mode']);
  });
});
