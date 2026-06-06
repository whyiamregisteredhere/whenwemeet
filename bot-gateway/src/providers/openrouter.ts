import type { ExtractedIntent, IntentProvider } from './types.js';

export class OpenRouterIntentProvider implements IntentProvider {
  async extractIntent(input: { text: string }): Promise<ExtractedIntent> {
    return { rawText: input.text };
  }
}
