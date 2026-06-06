import type { ExtractedIntent, IntentProvider } from './types.js';
import { buildExtractionSystemPrompt } from '../domain/extractionPolicy.js';
import { sanitizeExtractedIntent } from './sanitizeIntent.js';

export class OpenAIIntentProvider implements IntentProvider {
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly baseUrl = 'https://api.openai.com/v1',
    private readonly timeoutMs = 8000
  ) {}

  async extractIntent(input: { text: string; nowIso: string }): Promise<ExtractedIntent> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        'content-type': 'application/json'
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: this.model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: buildExtractionSystemPrompt() },
          { role: 'user', content: JSON.stringify({ now_iso: input.nowIso, text: input.text }) }
        ]
      })
    }).finally(() => clearTimeout(timer));
    if (!response.ok) {
      throw new Error(`openai_extract_failed:${response.status}`);
    }
    const parsed = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const content = parsed.choices?.[0]?.message?.content ?? '{}';
    return { rawText: input.text, ...sanitizeExtractedIntent(JSON.parse(content)) } as ExtractedIntent;
  }
}
