import type { BotAction, BotDraft, ConversationState } from './types.js';
import { applyDefaults, listMissingFields, parsePhase1Intent } from './parsePhase1Intent.js';
import { canceledText, helpText, missingDatesText, missingDurationText, missingTimeWindowText, missingTimezoneText, oversizedText, unsupportedText } from '../platforms/telegram/formatters.js';
import { clampInput, MAX_INPUT_CHARS } from '../guardrails/inputLimits.js';
import { isSchedulingIntent } from '../guardrails/intentPolicy.js';

export const BOT_COMMANDS = ['/create', '/status', '/top', '/cancel', '/help'] as const;

export type IncomingMessageContext = {
  text: string;
  now?: Date;
  existingState: ConversationState | null;
};

export function keyForConversation(chatId: number, userId: number): string {
  return `${chatId}:${userId}`;
}

function mergeDraft(existing: Partial<BotDraft>, patch: Partial<BotDraft>): Partial<BotDraft> {
  const merged: Partial<BotDraft> = { ...existing };
  for (const [key, value] of Object.entries(patch) as Array<[keyof BotDraft, BotDraft[keyof BotDraft]]>) {
    if (value !== undefined) {
      merged[key] = value as never;
    }
  }
  merged.allowIfNeeded = true;
  return merged;
}

export function decideBotAction(input: IncomingMessageContext): { action: BotAction; nextDraft?: Partial<BotDraft> } {
  const trimmed = input.text.trim();
  if (!trimmed) return { action: { type: 'reply', text: helpText() } };
  if (trimmed.length > MAX_INPUT_CHARS) return { action: { type: 'reply', text: oversizedText() } };
  if (/^\/help\b/i.test(trimmed)) return { action: { type: 'reply', text: helpText() } };
  if (/^\/cancel\b/i.test(trimmed)) return { action: { type: 'cancel' } };
  if (/^\/status\b/i.test(trimmed)) {
    const slug = trimmed.split(/\s+/)[1] ?? '';
    if (!slug) return { action: { type: 'reply', text: unsupportedText() } };
    return { action: { type: 'status', slug } };
  }
  if (/\b(every|weekdays|weekends|biweekly|monthly)\b/i.test(trimmed)) {
    return { action: { type: 'reply', text: unsupportedText() } };
  }
  if (!isSchedulingIntent(trimmed) && !input.existingState) {
    return { action: { type: 'reply', text: helpText() } };
  }

  const patch = parsePhase1Intent(clampInput(trimmed), input.now);
  const merged = mergeDraft(input.existingState?.draft ?? {}, patch);
  const missing = listMissingFields(merged);
  if (missing.length > 0) {
    const first = missing[0];
    if (first === 'timezone') return { action: { type: 'reply', text: missingTimezoneText() }, nextDraft: merged };
    if (first === 'dates') return { action: { type: 'reply', text: missingDatesText() }, nextDraft: merged };
    if (first === 'duration') return { action: { type: 'reply', text: missingDurationText() }, nextDraft: merged };
    return { action: { type: 'reply', text: missingTimeWindowText() }, nextDraft: merged };
  }
  return { action: { type: 'create', draft: applyDefaults(merged) }, nextDraft: applyDefaults(merged) };
}
