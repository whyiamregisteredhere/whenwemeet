export type BotConfig = {
  port: number;
  telegramWebhookSecret: string;
  telegramBotToken: string;
  telegramApiBaseUrl: string;
  opsToken: string;
  claimSecret: string;
  disableCreate: boolean;
  disableProviderCalls: boolean;
  disableGroupUsage: boolean;
  backendBaseUrl: string;
  backendToken: string;
  stateFilePath: string;
  eventContextFilePath: string;
  webhookDedupeFilePath: string;
  draftTtlHours: number;
  claimTtlMinutes: number;
  eventContextTtlDays: number;
  dedupeTtlMinutes: number;
  clarificationCap: number;
  userRequestsPerMinute: number;
  chatRequestsPerMinute: number;
  aiExtractionsPerHour: number;
  aiProviderInputChars: number;
  aiProviderTimeoutMs: number;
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
    telegramApiBaseUrl: (env.TELEGRAM_API_BASE_URL ?? 'https://api.telegram.org').trim().replace(/\/+$/, ''),
    opsToken: (env.BOT_OPS_TOKEN ?? '').trim(),
    claimSecret: (env.BOT_CLAIM_SECRET ?? '').trim(),
    disableCreate: (env.BOT_DISABLE_CREATE ?? 'false').trim().toLowerCase() === 'true',
    disableProviderCalls: (env.BOT_DISABLE_PROVIDER_CALLS ?? 'false').trim().toLowerCase() === 'true',
    disableGroupUsage: (env.BOT_DISABLE_GROUP_USAGE ?? 'false').trim().toLowerCase() === 'true',
    backendBaseUrl: (env.BOT_BACKEND_BASE_URL ?? 'http://127.0.0.1:8080').trim(),
    backendToken: (env.BOT_BACKEND_TOKEN ?? '').trim(),
    stateFilePath: (env.BOT_STATE_FILE_PATH ?? 'data/bot-state.json').trim(),
    eventContextFilePath: (env.BOT_EVENT_CONTEXT_FILE_PATH ?? 'data/bot-event-context.json').trim(),
    webhookDedupeFilePath: (env.BOT_WEBHOOK_DEDUPE_FILE_PATH ?? 'data/bot-dedupe.json').trim(),
    draftTtlHours: Number(env.BOT_DRAFT_TTL_HOURS ?? '24'),
    claimTtlMinutes: Number(env.BOT_CLAIM_TTL_MINUTES ?? '60'),
    eventContextTtlDays: Number(env.BOT_EVENT_CONTEXT_TTL_DAYS ?? '30'),
    dedupeTtlMinutes: Number(env.BOT_DEDUPE_TTL_MINUTES ?? '15'),
    clarificationCap: Number(env.BOT_CLARIFICATION_CAP ?? '5'),
    userRequestsPerMinute: Number(env.BOT_USER_REQUESTS_PER_MINUTE ?? '12'),
    chatRequestsPerMinute: Number(env.BOT_CHAT_REQUESTS_PER_MINUTE ?? '30'),
    aiExtractionsPerHour: Number(env.BOT_AI_EXTRACTIONS_PER_HOUR ?? '20'),
    aiProviderInputChars: Number(env.BOT_AI_PROVIDER_INPUT_CHARS ?? '1200'),
    aiProviderTimeoutMs: Number(env.BOT_AI_PROVIDER_TIMEOUT_MS ?? '8000'),
    aiProvider: ((env.BOT_AI_PROVIDER ?? 'disabled').trim() as BotConfig['aiProvider']),
    aiModel: (env.BOT_AI_MODEL ?? 'gpt-4.1-mini').trim(),
    openAIKey: (env.OPENAI_API_KEY ?? '').trim(),
    openAIBaseUrl: (env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').trim(),
    openRouterKey: (env.OPENROUTER_API_KEY ?? '').trim(),
    openRouterBaseUrl: (env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1').trim()
  };
}

export function runtimeConfigIssues(config: BotConfig): string[] {
  const issues: string[] = [];
  if (!config.telegramWebhookSecret) issues.push('missing_telegram_webhook_secret');
  if (!config.telegramBotToken) issues.push('missing_telegram_bot_token');
  if (!config.backendBaseUrl) issues.push('missing_backend_base_url');
  if (!config.backendToken) issues.push('missing_backend_token');
  if (!config.opsToken) issues.push('missing_ops_token');
  if (!config.claimSecret) issues.push('missing_claim_secret');
  if (config.aiProvider === 'openai' && !config.openAIKey) issues.push('missing_openai_api_key');
  if (config.aiProvider === 'openrouter' && !config.openRouterKey) issues.push('missing_openrouter_api_key');
  return issues;
}
