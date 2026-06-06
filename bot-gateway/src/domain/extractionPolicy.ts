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
    'Return only JSON fields relevant to event creation.',
    'Do not invent values when unclear.',
    'Prefer omission over guessing.',
    'Use event_type one_time or recurring only.',
    'For one-time dates use YYYY-MM-DD strings when explicit or high-confidence.',
    'For time windows use 24h HH:MM strings.'
  ].join(' ');
}
