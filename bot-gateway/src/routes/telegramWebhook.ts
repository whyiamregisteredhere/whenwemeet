import { parseTelegramUpdate } from '../platforms/telegram/parseUpdate.js';

export type TelegramWebhookResult = {
  status: number;
  body: string;
};

export async function handleTelegramWebhook(input: {
  secretHeader: string;
  expectedSecret: string;
  body: string;
}): Promise<TelegramWebhookResult> {
  if (!input.expectedSecret || input.secretHeader !== input.expectedSecret) {
    return { status: 401, body: JSON.stringify({ error: 'unauthorized' }) };
  }
  const parsed = parseTelegramUpdate(JSON.parse(input.body || '{}'));
  return {
    status: 202,
    body: JSON.stringify({ status: 'accepted', text_length: parsed.text.length })
  };
}
