export type BotConfig = {
  port: number;
  telegramWebhookSecret: string;
  telegramBotToken: string;
  backendBaseUrl: string;
  backendToken: string;
  stateFilePath: string;
  claimFilePath: string;
  webhookDedupeFilePath: string;
  draftTtlHours: number;
  claimTtlMinutes: number;
  dedupeTtlMinutes: number;
  clarificationCap: number;
  aiProvider: 'openai' | 'openrouter' | 'disabled';
  aiModel: string;
  openAIKey: string;
  openAIBaseUrl: string;
  openRouterKey: string;
  openRouterBaseUrl: string;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BotConfig {
  return {
    port: Number(env.BOT_GATEWAY_PORT ?? '8090'),
    telegramWebhookSecret: (env.TELEGRAM_WEBHOOK_SECRET ?? '').trim(),
    telegramBotToken: (env.TELEGRAM_BOT_TOKEN ?? '').trim(),
    backendBaseUrl: (env.BOT_BACKEND_BASE_URL ?? 'http://127.0.0.1:8080').trim(),
    backendToken: (env.BOT_BACKEND_TOKEN ?? '').trim(),
    stateFilePath: (env.BOT_STATE_FILE_PATH ?? 'data/bot-state.json').trim(),
    claimFilePath: (env.BOT_CLAIM_FILE_PATH ?? 'data/bot-claims.json').trim(),
    webhookDedupeFilePath: (env.BOT_WEBHOOK_DEDUPE_FILE_PATH ?? 'data/bot-dedupe.json').trim(),
    draftTtlHours: Number(env.BOT_DRAFT_TTL_HOURS ?? '24'),
    claimTtlMinutes: Number(env.BOT_CLAIM_TTL_MINUTES ?? '60'),
    dedupeTtlMinutes: Number(env.BOT_DEDUPE_TTL_MINUTES ?? '15'),
    clarificationCap: Number(env.BOT_CLARIFICATION_CAP ?? '5'),
    aiProvider: ((env.BOT_AI_PROVIDER ?? 'disabled').trim() as BotConfig['aiProvider']),
    aiModel: (env.BOT_AI_MODEL ?? 'gpt-4.1-mini').trim(),
    openAIKey: (env.OPENAI_API_KEY ?? '').trim(),
    openAIBaseUrl: (env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').trim(),
    openRouterKey: (env.OPENROUTER_API_KEY ?? '').trim(),
    openRouterBaseUrl: (env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1').trim()
  };
}
