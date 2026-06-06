import type { ExtractedIntent } from '../providers/types.js';

export function validateIntent(intent: ExtractedIntent): { ok: boolean; code?: string } {
  if (!intent.rawText.trim()) return { ok: false, code: 'empty_intent' };
  return { ok: true };
}
