import type { BotConfig } from '../config.js';
import type { BackendClientLike } from '../infra/backendClient.js';
import type { BotStateStore } from '../infra/botStateStore.js';
import { parseTelegramUpdate } from '../platforms/telegram/parseUpdate.js';
import { sendTelegramDm } from '../platforms/telegram/sendDm.js';
import { sendTelegramMessage } from '../platforms/telegram/sendMessage.js';
import { dmDeliveryDeferredText } from '../platforms/telegram/formatters.js';
import { runConversation } from '../domain/conversationEngine.js';

export type TelegramWebhookResult = {
  status: number;
  body: string;
};

export async function handleTelegramWebhook(input: {
  secretHeader: string;
  config: BotConfig;
  body: string;
  stateStore: BotStateStore;
  backendClient: BackendClientLike;
  now?: Date;
}): Promise<TelegramWebhookResult> {
  if (!input.config.telegramWebhookSecret || input.secretHeader !== input.config.telegramWebhookSecret) {
    return { status: 401, body: JSON.stringify({ error: 'unauthorized' }) };
  }
  const parsed = parseTelegramUpdate(JSON.parse(input.body || '{}'));
  const result = await runConversation({
    update: parsed,
    stateStore: input.stateStore,
    backendClient: input.backendClient,
    now: input.now
  });

  let sentPublic = false;
  let sentPrivate = false;
  if (result.publicText && parsed.chatId) {
    await sendTelegramMessage({
      token: input.config.telegramBotToken,
      chatId: parsed.chatId,
      text: result.publicText,
      replyToMessageId: parsed.messageId
    });
    sentPublic = true;
  }
  if (result.privateText && parsed.userId) {
    try {
      await sendTelegramDm({ token: input.config.telegramBotToken, userId: parsed.userId, text: result.privateText });
      sentPrivate = true;
    } catch {
      if (parsed.chatId && parsed.chatType !== 'private') {
        await sendTelegramMessage({
          token: input.config.telegramBotToken,
          chatId: parsed.chatId,
          text: dmDeliveryDeferredText(),
          replyToMessageId: parsed.messageId
        });
      }
    }
  }

  return {
    status: 202,
    body: JSON.stringify({ status: 'accepted', sent: { public: sentPublic, private: sentPrivate } })
  };
}
