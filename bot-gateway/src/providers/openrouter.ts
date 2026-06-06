import { OpenAIIntentProvider } from './openai.js';

export class OpenRouterIntentProvider extends OpenAIIntentProvider {
  constructor(apiKey: string, model: string, baseUrl = 'https://openrouter.ai/api/v1') {
    super(apiKey, model, baseUrl);
  }
}
