import type { BotAction, BotDraft, ConversationState } from './types.js';
import type { IntentProvider } from '../providers/types.js';
import { applyDefaults, listMissingFields, parsePhase1Intent } from './parsePhase1Intent.js';
import { helpText, missingDatesText, missingDurationText, missingRecurringWeekdaysText, missingSpecificTimesText, missingSlugText, missingTimeWindowText, missingTimezoneText, oversizedText, unsupportedText } from '../platforms/telegram/formatters.js';
import { clampInput, MAX_INPUT_CHARS } from '../guardrails/inputLimits.js';
import { isSchedulingIntent } from '../guardrails/intentPolicy.js';
import { clampExtractionInput, shouldUseStructuredExtraction } from './extractionPolicy.js';

export const BOT_COMMANDS = ['/create', '/status', '/top', '/cancel', '/help'] as const;
const commandSuffix = '(?:@[A-Za-z0-9_]{1,64})?';

export type IncomingMessageContext = {
  text: string;
  replyText?: string;
  chatFallbackSlug?: string;
  extractionInputChars?: number;
  now?: Date;
  existingState: ConversationState | null;
  provider?: IntentProvider | null;
};

export function keyForConversation(chatId: number, userId: number, threadId?: string): string {
  return threadId ? `${chatId}:${threadId}:${userId}` : `${chatId}:${userId}`;
}

function extractSlugFromText(text?: string): string | undefined {
  if (!text) return undefined;
  const urlMatch = text.match(/https?:\/\/[^\s]+\/(?:e|s)\/([A-Za-z0-9_-]{3,64})\b/);
  if (urlMatch) return urlMatch[1];
  const bareMatch = text.match(/\b([A-Za-z0-9_-]{3,64})\b/);
  return bareMatch?.[1];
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


function inferReplyTitle(replyText?: string): string | undefined {
  if (!replyText) return undefined;
  const cleaned = replyText.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 3 || cleaned.length > 80) return undefined;
  if (/\b(https?:\/\/|@\w+|\/status|\/top|\/create|next week|today|tomorrow|this weekend|\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2})\b/i.test(cleaned)) {
    return undefined;
  }
  return cleaned.replace(/[?!.,;:]+$/, '');
}

async function resolveDraft(input: IncomingMessageContext): Promise<Partial<BotDraft>> {
  const trimmed = clampInput(input.text);
  let merged = mergeDraft(input.existingState?.draft ?? {}, parsePhase1Intent(trimmed, input.now));
  if (!merged.title) {
    const replyTitle = inferReplyTitle(input.replyText);
    if (replyTitle) {
      merged = mergeDraft(merged, { title: replyTitle });
    }
  }
  const extractionInputChars = input.extractionInputChars;
  if (input.provider && shouldUseStructuredExtraction(trimmed, extractionInputChars) && listMissingFields(merged).length > 0) {
    try {
      const extracted = await input.provider.extractIntent({ text: clampExtractionInput(trimmed, extractionInputChars), nowIso: (input.now ?? new Date()).toISOString() });
      merged = mergeDraft(merged, extracted);
    } catch {
      return merged;
    }
  }
  return merged;
}

export async function decideBotAction(input: IncomingMessageContext): Promise<{ action: BotAction; nextDraft?: Partial<BotDraft> }> {
  const trimmed = input.text.trim();
  const commandText = trimmed.replace(/^@[A-Za-z0-9_]{1,64}\s+(?=\/(?:create|status|top|cancel|help)(?:@|\b))/i, '');
  const createCommand = new RegExp(`^/create${commandSuffix}\\b`, 'i');
  const helpCommand = new RegExp(`^/help${commandSuffix}\\b`, 'i');
  const cancelCommand = new RegExp(`^/cancel${commandSuffix}\\b`, 'i');
  const statusCommand = new RegExp(`^/(status|top)${commandSuffix}\\b`, 'i');
  const topCommand = new RegExp(`^/top${commandSuffix}\\b`, 'i');
  const createMode = createCommand.test(commandText);
  const normalizedText = createMode ? commandText.replace(createCommand, '').trim() : trimmed;
  if (!trimmed) return { action: { type: 'reply', text: helpText() } };
  if (trimmed.length > MAX_INPUT_CHARS) return { action: { type: 'reply', text: oversizedText() } };
  if (helpCommand.test(commandText)) return { action: { type: 'reply', text: helpText() } };
  if (cancelCommand.test(commandText)) return { action: { type: 'cancel' } };
  if (statusCommand.test(commandText)) {
    const mode = topCommand.test(commandText) ? 'top' : 'status';
    const explicitArg = commandText.split(/\s+/)[1] ?? '';
    const slug = extractSlugFromText(explicitArg) ?? extractSlugFromText(input.replyText) ?? input.chatFallbackSlug ?? '';
    if (!slug) return { action: { type: 'reply', text: missingSlugText(mode) } };
    return { action: { type: 'status', slug, mode } };
  }
  if (createMode && !normalizedText) {
    return { action: { type: 'reply', text: helpText() } };
  }
  if (/\b(biweekly|monthly)\b/i.test(normalizedText)) {
    return { action: { type: 'reply', text: unsupportedText() } };
  }
  if (!createMode && !isSchedulingIntent(normalizedText) && !input.existingState) {
    return { action: { type: 'reply', text: helpText() } };
  }

  const merged = await resolveDraft({ ...input, text: normalizedText });
  const missing = listMissingFields(merged);
  if (missing.length > 0) {
    const first = missing[0];
    if (first === 'timezone') return { action: { type: 'reply', text: missingTimezoneText() }, nextDraft: merged };
    if (first === 'dates') return { action: { type: 'reply', text: missingDatesText() }, nextDraft: merged };
    if (first === 'recurring_weekdays') return { action: { type: 'reply', text: missingRecurringWeekdaysText() }, nextDraft: merged };
    if (first === 'duration') return { action: { type: 'reply', text: missingDurationText() }, nextDraft: merged };
    if (first === 'time_window' && merged.timeMode === 'specific_slots') return { action: { type: 'reply', text: missingSpecificTimesText() }, nextDraft: merged };
    return { action: { type: 'reply', text: missingTimeWindowText() }, nextDraft: merged };
  }
  return { action: { type: 'create', draft: applyDefaults(merged) }, nextDraft: applyDefaults(merged) };
}
