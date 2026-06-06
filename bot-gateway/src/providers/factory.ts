import type { BotConfig } from '../config.js';
import type { IntentProvider } from './types.js';
import { OpenAIIntentProvider } from './openai.js';
import { OpenRouterIntentProvider } from './openrouter.js';

export function buildIntentProvider(config: BotConfig): IntentProvider | null {
  if (config.aiProvider === 'openai' && config.openAIKey) {
    return new OpenAIIntentProvider(config.openAIKey, config.aiModel, config.openAIBaseUrl, config.aiProviderTimeoutMs);
  }
  if (config.aiProvider === 'openrouter' && config.openRouterKey) {
    return new OpenRouterIntentProvider(config.openRouterKey, config.aiModel, config.openRouterBaseUrl, config.aiProviderTimeoutMs);
  }
  return null;
}
