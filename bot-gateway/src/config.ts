export type BotConfig = {
  port: number;
  telegramWebhookSecret: string;
  backendBaseUrl: string;
  backendToken: string;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BotConfig {
  return {
    port: Number(env.BOT_GATEWAY_PORT ?? '8090'),
    telegramWebhookSecret: (env.TELEGRAM_WEBHOOK_SECRET ?? '').trim(),
    backendBaseUrl: (env.BOT_BACKEND_BASE_URL ?? 'http://127.0.0.1:8080').trim(),
    backendToken: (env.BOT_BACKEND_TOKEN ?? '').trim()
  };
}
