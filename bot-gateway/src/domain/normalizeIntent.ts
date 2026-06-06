import type { ExtractedIntent } from '../providers/types.js';

export function normalizeIntent(intent: ExtractedIntent): ExtractedIntent {
  return { ...intent, rawText: intent.rawText.trim() };
}
