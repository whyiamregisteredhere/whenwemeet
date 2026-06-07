export const EXTRACTION_INPUT_CHAR_CAP = 1200;

export function shouldUseStructuredExtraction(text: string, limit = EXTRACTION_INPUT_CHAR_CAP): boolean {
  const trimmed = text.trim();
  return trimmed.length > 0 && trimmed.length <= limit;
}

export function clampExtractionInput(text: string, limit = EXTRACTION_INPUT_CHAR_CAP): string {
  return text.trim().slice(0, limit);
}

export function buildExtractionSystemPrompt(): string {
  return [
    'You extract scheduling intent for a Telegram scheduling bot.',
    'Return only one JSON object with fields relevant to event creation. Do not return markdown.',
    'Support multilingual user text, including English, Ukrainian, Russian, Hindi, Spanish, French, and Japanese.',
    'Internally translate user intent into this canonical schema instead of returning translated prose.',
    'Normalize dates, times, weekdays, event types, booleans, and modes into the schema values below.',
    'Preserve user-facing title, contact_label, comment_label, custom_slug, and access_passcode only when explicitly provided by the user.',
    'Use these JSON field names when applicable: title, event_type, timezone, slot_duration_minutes, one_time_dates, recurring_weekdays, time_mode, daily_start_time, daily_end_time, proposed_slots, anonymous_mode, require_contact, contact_label, require_comment, comment_label, access_passcode, custom_slug, expiration_days.',
    'Do not invent values when unclear.',
    'Prefer omission over guessing.',
    'Use event_type one_time or recurring only.',
    'If the user includes an IANA timezone like America/Toronto or Europe/Kyiv, copy it exactly into timezone.',
    'If the user includes duration in minutes, return slot_duration_minutes as a number.',
    'For one-time dates use YYYY-MM-DD strings when explicit or high-confidence.',
    'For time windows use 24h HH:MM strings in daily_start_time and daily_end_time and set time_mode to any_time.',
    'For exact proposed slots, return proposed_slots items with date or weekday plus time.'
  ].join(' ');
}
