import { describe, expect, it } from 'vitest';
import { sanitizeExtractedIntent } from '../providers/sanitizeIntent.js';

describe('sanitizeExtractedIntent', () => {
  it('keeps only allowed and validated fields', () => {
    const parsed = sanitizeExtractedIntent({
      title: 'Team sync',
      event_type: 'one_time',
      event_timezone: 'America/Toronto',
      slot_duration_minutes: 60,
      anonymous_mode: true,
      one_time_dates: ['2026-06-10', 'bad-date'],
      recurring_weekdays: [2, 4, 9],
      proposed_slots: [{ date: '2026-06-10', time: '18:00' }, { date: 'bad', time: '19:00' }],
      expiration_days: 10,
      custom_slug: 'Team-Sync',
      injected: 'ignore-me'
    });
    expect(parsed).toEqual({
      title: 'Team sync',
      eventType: 'one_time',
      timezone: 'America/Toronto',
      durationMinutes: 60,
      anonymousMode: true,
      oneTimeDates: ['2026-06-10'],
      recurringWeekdays: [2, 4],
      proposedSlots: [{ date: '2026-06-10', weekday: undefined, time: '18:00' }],
      expirationDays: 10,
      customSlug: 'team-sync',
      allowIfNeeded: true,
      requireContact: undefined,
      contactLabel: undefined,
      requireComment: undefined,
      commentLabel: undefined,
      accessPasscode: undefined,
      timeMode: undefined,
      dailyStartTime: undefined,
      dailyEndTime: undefined
    });
  });
});
