import { sendTelegramMessage } from './sendMessage.js';

export async function sendTelegramDm(input: { token: string; userId: number; text: string; apiBaseUrl?: string }): Promise<boolean> {
  return sendTelegramMessage({ token: input.token, chatId: input.userId, text: input.text, apiBaseUrl: input.apiBaseUrl });
}
