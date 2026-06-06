import type { BotConfig } from '../config.js';
import type { BackendClientLike } from '../infra/backendClient.js';
import type { EventContextStore } from '../infra/eventContextStore.js';
import { sendTelegramMessage } from '../platforms/telegram/sendMessage.js';
import { statusLockedText, statusNoVotesText, statusOpenText, topSlotsText } from '../platforms/telegram/formatters.js';

export type PostStatusPreviewResult = {
  status: number;
  body: string;
  meta: Record<string, unknown>;
};

export async function postStatusPreview(input: {
  authorizationHeader: string;
  config: BotConfig;
  slug: string;
  mode?: 'status' | 'top';
  eventContextStore: EventContextStore;
  backendClient: BackendClientLike;
  sendPublic?: typeof sendTelegramMessage;
  now?: Date;
}): Promise<PostStatusPreviewResult> {
  const expected = input.config.opsToken ? `Bearer ${input.config.opsToken}` : '';
  if (!expected || input.authorizationHeader.trim() !== expected) {
    return { status: 401, body: JSON.stringify({ error: 'unauthorized' }), meta: { outcome: 'unauthorized' } };
  }
  const context = await input.eventContextStore.getBySlug(input.slug, input.now);
  if (!context) {
    return { status: 404, body: JSON.stringify({ error: 'event_context_not_found' }), meta: { outcome: 'context_not_found' } };
  }
  const status = await input.backendClient.status(input.slug);
  const text = status.isLocked
    ? statusLockedText({ title: status.title, finalLabel: status.finalLabel })
    : input.mode === 'top'
      ? topSlotsText({
          title: status.title,
          participantCount: status.participantCount,
          participantUrl: status.participantUrl,
          slots: status.topSlots.map((slot) => `${slot.label} (${slot.availableCount} can make, ${slot.ifNeededCount} if needed, ${slot.cannotMakeCount} can't make)`)
        })
      : status.participantCount === 0 && status.participantUrl
        ? statusNoVotesText(status.participantUrl)
        : statusOpenText({ title: status.title, participantCount: status.participantCount, slots: status.topSlots.map((slot) => slot.label) });
  const send = input.sendPublic ?? sendTelegramMessage;
  const sent = await send({
    token: input.config.telegramBotToken,
    apiBaseUrl: input.config.telegramApiBaseUrl,
    chatId: context.chatId,
    text,
    threadId: context.threadId
  });
  return {
    status: sent ? 200 : 502,
    body: JSON.stringify({ ok: sent, slug: input.slug, chat_id: context.chatId, thread_id: context.threadId ?? '' }),
    meta: { outcome: sent ? 'sent' : 'send_failed', chatId: context.chatId, threadId: context.threadId ?? '' }
  };
}
