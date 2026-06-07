import type { BotConfig } from '../config.js';
import type { BackendClientLike } from '../infra/backendClient.js';
import type { BotStateStore } from '../infra/botStateStore.js';
import { decodeClaim, encodeClaim } from '../infra/claimCodec.js';
import type { EventContextStore } from '../infra/eventContextStore.js';
import type { WebhookDedupeStore } from '../infra/webhookDedupeStore.js';
import { parseTelegramUpdate } from '../platforms/telegram/parseUpdate.js';
import { sendTelegramDm } from '../platforms/telegram/sendDm.js';
import { sendTelegramMessage } from '../platforms/telegram/sendMessage.js';
import { claimInvalidText, claimSuccessText, dmDeliveryDeferredText, groupUsageDisabledText, rateLimitedText } from '../platforms/telegram/formatters.js';
import { runConversation } from '../domain/conversationEngine.js';
import type { IntentProvider } from '../providers/types.js';
import type { RequestRateLimiter } from '../guardrails/rateLimits.js';
import type { ExtractionBudgetStore } from '../guardrails/tokenBudget.js';

export type TelegramWebhookResult = {
  status: number;
  body: string;
  meta: Record<string, unknown>;
};

export async function handleTelegramWebhook(input: {
  secretHeader: string;
  config: BotConfig;
  body: string;
  stateStore: BotStateStore;
  eventContextStore: EventContextStore;
  dedupeStore: WebhookDedupeStore;
  rateLimiter: RequestRateLimiter;
  extractionBudget: ExtractionBudgetStore;
  backendClient: BackendClientLike;
  now?: Date;
  provider?: IntentProvider | null;
  sendPublic?: typeof sendTelegramMessage;
  sendPrivate?: typeof sendTelegramDm;
}): Promise<TelegramWebhookResult> {
  if (!input.config.telegramWebhookSecret || input.secretHeader !== input.config.telegramWebhookSecret) {
    return { status: 401, body: JSON.stringify({ error: 'unauthorized' }), meta: { outcome: 'unauthorized' } };
  }
  let parsedInput: unknown;
  try {
    parsedInput = JSON.parse(input.body || '{}');
  } catch {
    return { status: 400, body: JSON.stringify({ error: 'invalid_json' }), meta: { outcome: 'invalid_json' } };
  }
  const parsed = parseTelegramUpdate(parsedInput);
  const sendPublic = input.sendPublic ?? sendTelegramMessage;
  const sendPrivate = input.sendPrivate ?? sendTelegramDm;
  const now = input.now ?? new Date();
  if (input.config.disableGroupUsage && parsed.chatType !== 'private') {
    if (parsed.chatId) {
      await sendPublic({
        token: input.config.telegramBotToken,
        apiBaseUrl: input.config.telegramApiBaseUrl,
        chatId: parsed.chatId,
        threadId: parsed.threadId,
        text: groupUsageDisabledText(),
        replyToMessageId: parsed.messageId
      });
    }
    return { status: 202, body: JSON.stringify({ status: 'accepted', group_disabled: true }), meta: { outcome: 'group_disabled', chatType: parsed.chatType } };
  }
  if (parsed.chatId && !input.rateLimiter.allow(`chat:${parsed.chatId}`, input.config.chatRequestsPerMinute, 60 * 1000, now)) {
    if (parsed.chatId) {
      await sendPublic({
        token: input.config.telegramBotToken,
        apiBaseUrl: input.config.telegramApiBaseUrl,
        chatId: parsed.chatId,
        threadId: parsed.threadId,
        text: rateLimitedText(),
        replyToMessageId: parsed.messageId
      });
    }
    return { status: 202, body: JSON.stringify({ status: 'accepted', rate_limited: 'chat' }), meta: { outcome: 'rate_limited', scope: 'chat' } };
  }
  if (parsed.userId && !input.rateLimiter.allow(`user:${parsed.userId}`, input.config.userRequestsPerMinute, 60 * 1000, now)) {
    if (parsed.chatId) {
      await sendPublic({
        token: input.config.telegramBotToken,
        apiBaseUrl: input.config.telegramApiBaseUrl,
        chatId: parsed.chatId,
        threadId: parsed.threadId,
        text: rateLimitedText(),
        replyToMessageId: parsed.messageId
      });
    }
    return { status: 202, body: JSON.stringify({ status: 'accepted', rate_limited: 'user' }), meta: { outcome: 'rate_limited', scope: 'user' } };
  }
  if (parsed.updateId !== undefined) {
    const duplicate = await input.dedupeStore.seen(String(parsed.updateId), now);
    if (duplicate) {
      return { status: 202, body: JSON.stringify({ status: 'accepted', duplicate: true }), meta: { outcome: 'duplicate' } };
    }
  }
  const claimMatch = parsed.text.trim().match(/^\/claim\s+(\S+)$/i);
  if (claimMatch && parsed.userId) {
    const privateText = input.config.claimSecret
      ? decodeClaim({
          secret: input.config.claimSecret,
          token: claimMatch[1],
          userId: parsed.userId,
          nowMs: now.getTime()
        })
      : null;
    if (!privateText) {
      if (parsed.chatId) {
        await sendPublic({
          token: input.config.telegramBotToken,
          apiBaseUrl: input.config.telegramApiBaseUrl,
          chatId: parsed.chatId,
          threadId: parsed.threadId,
          text: claimInvalidText(),
          replyToMessageId: parsed.messageId
        });
      }
      return { status: 202, body: JSON.stringify({ status: 'accepted', sent: { public: false, private: false } }), meta: { outcome: 'claim_invalid' } };
    }
    if (parsed.chatId) {
      await sendPublic({
        token: input.config.telegramBotToken,
        apiBaseUrl: input.config.telegramApiBaseUrl,
        chatId: parsed.chatId,
        threadId: parsed.threadId,
        text: claimSuccessText(privateText),
        replyToMessageId: parsed.messageId
      });
    }
    return { status: 202, body: JSON.stringify({ status: 'accepted', sent: { public: true, private: false } }), meta: { outcome: 'claim_success' } };
  }
  let provider = input.provider;
  if (input.config.disableProviderCalls) {
    provider = null;
  }
  if (provider && parsed.userId) {
    const rawProvider = provider;
    const budgetKey = `user:${parsed.userId}`;
    provider = {
      async extractIntent(request: Parameters<IntentProvider['extractIntent']>[0]) {
        if (!input.extractionBudget.allow(budgetKey, input.config.aiExtractionsPerHour, 60 * 60 * 1000, now)) {
          throw new Error('provider_budget_exhausted');
        }
        return rawProvider.extractIntent(request);
      }
    };
  }
  const result = await runConversation({
    update: parsed,
    stateStore: input.stateStore,
    eventContextStore: input.eventContextStore,
    backendClient: input.backendClient,
    provider,
    clarificationCap: input.config.clarificationCap,
    extractionInputChars: input.config.aiProviderInputChars,
    disableCreate: input.config.disableCreate,
    now
  });

  let sentPublic = false;
  let sentPrivate = false;
  if (result.publicText && parsed.chatId) {
    sentPublic = await sendPublic({
      token: input.config.telegramBotToken,
      apiBaseUrl: input.config.telegramApiBaseUrl,
      chatId: parsed.chatId,
      threadId: parsed.threadId,
      text: result.publicText,
      replyToMessageId: parsed.messageId
    });
  }
  if (result.privateText && parsed.userId) {
    try {
      sentPrivate = await sendPrivate({
        token: input.config.telegramBotToken,
        apiBaseUrl: input.config.telegramApiBaseUrl,
        userId: parsed.userId,
        text: result.privateText
      });
      if (!sentPrivate && parsed.chatId && parsed.chatType !== 'private') {
        const claimCode = input.config.claimSecret
          ? encodeClaim({
              secret: input.config.claimSecret,
              userId: parsed.userId,
              privateText: result.privateText,
              expiresAtMs: now.getTime() + input.config.claimTtlMinutes * 60 * 1000
            })
          : '';
        await sendPublic({
          token: input.config.telegramBotToken,
          apiBaseUrl: input.config.telegramApiBaseUrl,
          chatId: parsed.chatId,
          threadId: parsed.threadId,
          text: claimCode ? `${dmDeliveryDeferredText()}\nUse /claim ${claimCode}` : dmDeliveryDeferredText(),
          replyToMessageId: parsed.messageId
        });
      }
    } catch {
      if (parsed.chatId && parsed.chatType !== 'private') {
        const claimCode = input.config.claimSecret
          ? encodeClaim({
              secret: input.config.claimSecret,
              userId: parsed.userId,
              privateText: result.privateText,
              expiresAtMs: now.getTime() + input.config.claimTtlMinutes * 60 * 1000
            })
          : '';
        await sendPublic({
          token: input.config.telegramBotToken,
          apiBaseUrl: input.config.telegramApiBaseUrl,
          chatId: parsed.chatId,
          threadId: parsed.threadId,
          text: claimCode ? `${dmDeliveryDeferredText()}\nUse /claim ${claimCode}` : dmDeliveryDeferredText(),
          replyToMessageId: parsed.messageId
        });
      }
    }
  }

  return {
    status: 202,
    body: JSON.stringify({ status: 'accepted', sent: { public: sentPublic, private: sentPrivate } }),
    meta: {
      outcome: sentPrivate ? 'sent_public_private' : sentPublic ? 'sent_public_only' : 'accepted',
      sentPublic,
      sentPrivate,
      chatType: parsed.chatType
    }
  };
}
