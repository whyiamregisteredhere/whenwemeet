import { missingRequiredFields } from './missingFields.js';

export function nextConversationAction(input: { timezone?: string; duration?: number }): { type: 'clarify' | 'ready'; missing?: string[] } {
  const missing = missingRequiredFields(input);
  if (missing.length > 0) return { type: 'clarify', missing };
  return { type: 'ready' };
}
