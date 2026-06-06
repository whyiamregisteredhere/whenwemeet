import type { ExtractedIntent, IntentProvider } from './types.js';
import { buildExtractionSystemPrompt } from '../domain/extractionPolicy.js';

export class OpenAIIntentProvider implements IntentProvider {
  constructor(private readonly apiKey: string, private readonly model: string, private readonly baseUrl = 'https://api.openai.com/v1') {}

  async extractIntent(input: { text: string; nowIso: string }): Promise<ExtractedIntent> {
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        model: this.model,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: buildExtractionSystemPrompt() },
          { role: 'user', content: JSON.stringify({ now_iso: input.nowIso, text: input.text }) }
        ]
      })
    });
    if (!response.ok) {
      throw new Error(`openai_extract_failed:${response.status}`);
    }
    const parsed = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const content = parsed.choices?.[0]?.message?.content ?? '{}';
    return { rawText: input.text, ...(JSON.parse(content) as object) } as ExtractedIntent;
  }
}
