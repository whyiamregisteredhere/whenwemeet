export type BotConfig = {
  port: number;
  telegramWebhookSecret: string;
  telegramBotToken: string;
  backendBaseUrl: string;
  backendToken: string;
  stateFilePath: string;
  claimFilePath: string;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BotConfig {
  return {
    port: Number(env.BOT_GATEWAY_PORT ?? '8090'),
    telegramWebhookSecret: (env.TELEGRAM_WEBHOOK_SECRET ?? '').trim(),
    telegramBotToken: (env.TELEGRAM_BOT_TOKEN ?? '').trim(),
    backendBaseUrl: (env.BOT_BACKEND_BASE_URL ?? 'http://127.0.0.1:8080').trim(),
    backendToken: (env.BOT_BACKEND_TOKEN ?? '').trim(),
    stateFilePath: (env.BOT_STATE_FILE_PATH ?? 'data/bot-state.json').trim(),
    claimFilePath: (env.BOT_CLAIM_FILE_PATH ?? 'data/bot-claims.json').trim()
  };
}
