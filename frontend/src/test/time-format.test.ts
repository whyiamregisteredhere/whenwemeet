import { afterEach, describe, expect, it } from 'vitest';
import { formatClock, getClockFormat, setClockFormat } from '../lib/time-format';

describe('saved clock format', () => {
  afterEach(() => localStorage.removeItem('when2plan_clock_format'));

  it('defaults to 24-hour time and persists a changed preference', () => {
    expect(getClockFormat()).toBe('24h');
    expect(formatClock(new Date('2027-01-01T17:05:00Z'), 'UTC')).toBe('17:05');
    setClockFormat('12h');
    expect(getClockFormat()).toBe('12h');
    expect(formatClock(new Date('2027-01-01T17:05:00Z'), 'UTC')).toBe('5:05 PM');
  });
});
