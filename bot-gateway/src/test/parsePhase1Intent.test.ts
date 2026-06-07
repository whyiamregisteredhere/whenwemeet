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

  it('extracts one or more explicit dates for direct create asks', () => {
    const oneDate = parsePhase1Intent('create a poll on 2026-06-10 from 18:00 to 20:00 America/Toronto for 60 minutes');
    const multipleDates = parsePhase1Intent('create a poll on 2026-06-10 and 2026-06-12 from 18:00 to 20:00 America/Toronto for 60 minutes');

    expect(oneDate.oneTimeDates).toEqual(['2026-06-10']);
    expect(oneDate.dailyStartTime).toBe('18:00');
    expect(oneDate.dailyEndTime).toBe('20:00');
    expect(oneDate.durationMinutes).toBe(60);
    expect(multipleDates.oneTimeDates).toEqual(['2026-06-10', '2026-06-12']);
  });

  it('extracts recurring weekdays', () => {
    const parsed = parsePhase1Intent('every Tuesday evening');
    expect(parsed.eventType).toBe('recurring');
    expect(parsed.recurringWeekdays).toEqual([2]);
  });

  it('extracts recurring weekdays and duration from direct weekday asks', () => {
    const parsed = parsePhase1Intent('schedule recurring team sync every Monday and Wednesday 09:00-11:00 Europe/London for 45 minutes');
    expect(parsed.eventType).toBe('recurring');
    expect(parsed.recurringWeekdays).toEqual([1, 3]);
    expect(parsed.dailyStartTime).toBe('09:00');
    expect(parsed.dailyEndTime).toBe('11:00');
    expect(parsed.durationMinutes).toBe(45);
    expect(parsed.timezone).toBe('Europe/London');
  });

  it('extracts one-time specific slots from explicit date-time pairs', () => {
    const parsed = parsePhase1Intent('create a vote 2026-06-10 18:00 and 2026-06-11 19:30 America/Toronto');
    expect(parsed.timeMode).toBe('specific_slots');
    expect(parsed.proposedSlots).toEqual([
      { date: '2026-06-10', time: '18:00' },
      { date: '2026-06-11', time: '19:30' }
    ]);
  });

  it('extracts recurring specific slots from weekday-time pairs', () => {
    const parsed = parsePhase1Intent('every Tuesday 18:00 and Thursday 19:30 America/Toronto');
    expect(parsed.timeMode).toBe('specific_slots');
    expect(parsed.proposedSlots).toEqual([
      { weekday: 2, time: '18:00' },
      { weekday: 4, time: '19:30' }
    ]);
  });

  it('extracts advanced creation flags from explicit request text', () => {
    const parsed = parsePhase1Intent('anonymous poll require email require note passcode Alpha1234 slug team-sync expire in 10 days America/Toronto');
    expect(parsed.anonymousMode).toBe(true);
    expect(parsed.requireContact).toBe(true);
    expect(parsed.contactLabel).toBe('Email');
    expect(parsed.requireComment).toBe(true);
    expect(parsed.commentLabel).toBe('Note');
    expect(parsed.accessPasscode).toBe('Alpha1234');
    expect(parsed.customSlug).toBe('team-sync');
    expect(parsed.expirationDays).toBe(10);
  });

  it('extracts advanced aliases and custom required-field labels', () => {
    const parsed = parsePhase1Intent('anonymous poll require Slack handle require agenda password Secret123 slug planning-sync expire in 14 days 2026-06-10 start 18:00 end 20:00 America/Toronto for 90 minutes');
    expect(parsed.anonymousMode).toBe(true);
    expect(parsed.requireContact).toBe(true);
    expect(parsed.contactLabel).toBe('Slack handle');
    expect(parsed.requireComment).toBe(true);
    expect(parsed.commentLabel).toBe('Agenda');
    expect(parsed.accessPasscode).toBe('Secret123');
    expect(parsed.customSlug).toBe('planning-sync');
    expect(parsed.expirationDays).toBe(14);
    expect(parsed.oneTimeDates).toEqual(['2026-06-10']);
    expect(parsed.dailyStartTime).toBe('18:00');
    expect(parsed.dailyEndTime).toBe('20:00');
    expect(parsed.durationMinutes).toBe(90);
  });

  it('extracts quoted titles deterministically', () => {
    const parsed = parsePhase1Intent('create a vote called "Team sync" next week evening America/Toronto');
    expect(parsed.title).toBe('Team sync');
  });

  it('extracts titles from for-clauses when safe', () => {
    const parsed = parsePhase1Intent('create a vote for Design review next week evening America/Toronto');
    expect(parsed.title).toBe('Design review');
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
