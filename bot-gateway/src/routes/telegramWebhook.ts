import type { BotConfig } from '../config.js';
import type { BackendClientLike } from '../infra/backendClient.js';
import type { BotStateStore } from '../infra/botStateStore.js';
import type { ClaimStore } from '../infra/claimStore.js';
import type { WebhookDedupeStore } from '../infra/webhookDedupeStore.js';
import { parseTelegramUpdate } from '../platforms/telegram/parseUpdate.js';
import { sendTelegramDm } from '../platforms/telegram/sendDm.js';
import { sendTelegramMessage } from '../platforms/telegram/sendMessage.js';
import { claimSuccessText, dmDeliveryDeferredText } from '../platforms/telegram/formatters.js';
import { runConversation } from '../domain/conversationEngine.js';
import type { IntentProvider } from '../providers/types.js';

export type TelegramWebhookResult = {
  status: number;
  body: string;
};

export async function handleTelegramWebhook(input: {
  secretHeader: string;
  config: BotConfig;
  body: string;
  stateStore: BotStateStore;
  claimStore: ClaimStore;
  dedupeStore: WebhookDedupeStore;
  backendClient: BackendClientLike;
  now?: Date;
  provider?: IntentProvider | null;
  sendPublic?: typeof sendTelegramMessage;
  sendPrivate?: typeof sendTelegramDm;
}): Promise<TelegramWebhookResult> {
  if (!input.config.telegramWebhookSecret || input.secretHeader !== input.config.telegramWebhookSecret) {
    return { status: 401, body: JSON.stringify({ error: 'unauthorized' }) };
  }
  const parsed = parseTelegramUpdate(JSON.parse(input.body || '{}'));
  const sendPublic = input.sendPublic ?? sendTelegramMessage;
  const sendPrivate = input.sendPrivate ?? sendTelegramDm;
  if (parsed.updateId !== undefined) {
    const duplicate = await input.dedupeStore.seen(String(parsed.updateId), input.now);
    if (duplicate) {
      return { status: 202, body: JSON.stringify({ status: 'accepted', duplicate: true }) };
    }
  }
  const claimMatch = parsed.text.trim().match(/^\/claim\s+(\S+)$/i);
  if (claimMatch && parsed.userId) {
    const record = await input.claimStore.consume(claimMatch[1], parsed.userId, input.now);
    if (!record) {
      return { status: 202, body: JSON.stringify({ status: 'accepted', sent: { public: false, private: false } }) };
    }
    if (parsed.chatId) {
      await sendPublic({ token: input.config.telegramBotToken, chatId: parsed.chatId, text: claimSuccessText(record.privateText), replyToMessageId: parsed.messageId });
    }
    return { status: 202, body: JSON.stringify({ status: 'accepted', sent: { public: true, private: false } }) };
  }
  const result = await runConversation({
    update: parsed,
    stateStore: input.stateStore,
    backendClient: input.backendClient,
    provider: input.provider,
    clarificationCap: input.config.clarificationCap,
    now: input.now
  });

  let sentPublic = false;
  let sentPrivate = false;
  if (result.publicText && parsed.chatId) {
    sentPublic = await sendPublic({
      token: input.config.telegramBotToken,
      chatId: parsed.chatId,
      text: result.publicText,
      replyToMessageId: parsed.messageId
    });
  }
  if (result.privateText && parsed.userId) {
    try {
      sentPrivate = await sendPrivate({ token: input.config.telegramBotToken, userId: parsed.userId, text: result.privateText });
      if (!sentPrivate && parsed.chatId && parsed.chatType !== 'private') {
        const claimCode = Math.random().toString(36).slice(2, 10);
        await input.claimStore.put({ code: claimCode, userId: parsed.userId, privateText: result.privateText, createdAt: (input.now ?? new Date()).toISOString() });
        await sendPublic({
          token: input.config.telegramBotToken,
          chatId: parsed.chatId,
          text: `${dmDeliveryDeferredText()}\nUse /claim ${claimCode}`,
          replyToMessageId: parsed.messageId
        });
      }
    } catch {
      if (parsed.chatId && parsed.chatType !== 'private') {
        const claimCode = Math.random().toString(36).slice(2, 10);
        await input.claimStore.put({ code: claimCode, userId: parsed.userId, privateText: result.privateText, createdAt: (input.now ?? new Date()).toISOString() });
        await sendPublic({
          token: input.config.telegramBotToken,
          chatId: parsed.chatId,
          text: `${dmDeliveryDeferredText()}\nUse /claim ${claimCode}`,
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
