import type { BotDraft } from '../domain/types.js';

export type ExtractedIntent = Partial<BotDraft> & {
  rawText: string;
  title?: string;
};

export interface IntentProvider {
  extractIntent(input: { text: string; nowIso: string }): Promise<ExtractedIntent>;
}
