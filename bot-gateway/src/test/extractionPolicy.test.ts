import { describe, expect, it } from 'vitest';
import { buildExtractionSystemPrompt } from '../domain/extractionPolicy.js';

describe('buildExtractionSystemPrompt', () => {
  it('names the schema fields needed by multilingual provider extraction', () => {
    const prompt = buildExtractionSystemPrompt();

    expect(prompt).toContain('multilingual');
    expect(prompt).toContain('Russian');
    expect(prompt).toContain('canonical schema');
    expect(prompt).toContain('Normalize dates, times, weekdays');
    expect(prompt).toContain('Preserve user-facing title');
    expect(prompt).toContain('timezone');
    expect(prompt).toContain('slot_duration_minutes');
    expect(prompt).toContain('one_time_dates');
    expect(prompt).toContain('daily_start_time');
    expect(prompt).toContain('daily_end_time');
    expect(prompt).toContain('proposed_slots');
  });
});
