import type { BackendClientLike } from '../infra/backendClient.js';
import type { BotStateStore } from '../infra/botStateStore.js';
import type { EventContextStore } from '../infra/eventContextStore.js';
import type { IntentProvider } from '../providers/types.js';
import type { TelegramParsedUpdate } from '../platforms/telegram/parseUpdate.js';
import { createdGroupText, createdPrivateText, organizerDmSentText, statusLockedText, statusNoVotesText, statusOpenText, topSlotsText, unsupportedText, canceledText, createFailureText, clarificationCapText, createDisabledText, statusErrorText } from '../platforms/telegram/formatters.js';
import { decideBotAction, keyForConversation } from './commands.js';
import type { ConversationState } from './types.js';

export type ConversationOutput = {
  publicText?: string;
  privateText?: string;
};

export async function runConversation(input: {
  update: TelegramParsedUpdate;
  stateStore: BotStateStore;
  eventContextStore: EventContextStore;
  backendClient: BackendClientLike;
  provider?: IntentProvider | null;
  clarificationCap: number;
  extractionInputChars?: number;
  disableCreate?: boolean;
  now?: Date;
}): Promise<ConversationOutput> {
  const { update, stateStore, eventContextStore, backendClient } = input;
  if (!update.chatId || !update.userId) {
    return { publicText: unsupportedText() };
  }
  const key = keyForConversation(update.chatId, update.userId, update.threadId);
  const existingState = await stateStore.get(key, input.now);
  const latestEventContext = await eventContextStore.getLatestForChat(update.chatId, update.threadId, input.now);
  const decision = await decideBotAction({
    text: update.text,
    replyText: update.replyText,
    chatFallbackSlug: latestEventContext?.slug,
    extractionInputChars: input.extractionInputChars,
    now: input.now,
    existingState,
    provider: input.provider
  });

  if (decision.action.type === 'cancel') {
    await stateStore.delete(key);
    return { publicText: canceledText() };
  }

  if (decision.action.type === 'status') {
    try {
      const status = await backendClient.status(decision.action.slug);
      if (status.isLocked) {
        return { publicText: statusLockedText({ title: status.title, finalLabel: status.finalLabel }) };
      }
      if (decision.action.mode === 'top') {
        return {
          publicText: topSlotsText({
            title: status.title,
            participantCount: status.participantCount,
            participantUrl: status.participantUrl,
            slots: status.topSlots.map((slot) => `${slot.label} (${slot.availableCount} can make, ${slot.ifNeededCount} if needed, ${slot.cannotMakeCount} can't make)`)
          })
        };
      }
      if (status.participantCount === 0 && status.participantUrl) {
        return { publicText: statusNoVotesText(status.participantUrl) };
      }
      return { publicText: statusOpenText({ title: status.title, participantCount: status.participantCount, slots: status.topSlots.map((slot) => slot.label) }) };
    } catch {
      return { publicText: statusErrorText() };
    }
  }

  if (decision.action.type === 'reply') {
    if (decision.nextDraft) {
      const clarificationCount = (existingState?.clarificationCount ?? 0) + 1;
      if (clarificationCount > input.clarificationCap) {
        await stateStore.delete(key);
        return { publicText: clarificationCapText() };
      }
      const next: ConversationState = {
        key,
        chatId: update.chatId,
        threadId: update.threadId,
        userId: update.userId,
        chatType: update.chatType,
        draft: decision.nextDraft,
        clarificationCount,
        updatedAt: (input.now ?? new Date()).toISOString()
      };
      await stateStore.put(next);
    }
    return { publicText: decision.action.text };
  }

  if (decision.action.type === 'create') {
    if (input.disableCreate) {
      return { publicText: createDisabledText() };
    }
    try {
      const created = await backendClient.createEvent(decision.action.draft);
      await stateStore.delete(key);
      try {
        await backendClient.registerChatContext({ slug: created.slug, chatId: update.chatId, threadId: update.threadId });
      } catch {
        // Best-effort only. Chat context registration must not block poll creation.
      }
      await eventContextStore.put({
        slug: created.slug,
        chatId: update.chatId,
        threadId: update.threadId,
        createdByUserId: update.userId,
        participantUrl: created.participantUrl,
        title: decision.action.draft.title,
        createdAt: (input.now ?? new Date()).toISOString(),
        updatedAt: (input.now ?? new Date()).toISOString()
      }, input.now);
      if (update.chatType === 'private') {
        return { publicText: createdPrivateText({
          organizerUrl: created.organizerUrl,
          participantUrl: created.participantUrl,
          dateSummary: created.dateSummary,
          timeSummary: created.timeSummary,
          durationSummary: created.durationSummary
        }) };
      }
      return {
        publicText: createdGroupText({
          participantUrl: created.participantUrl,
          timezone: created.timezone,
          dateSummary: created.dateSummary,
          timeSummary: created.timeSummary,
          durationSummary: created.durationSummary
        }) + '\n\n' + organizerDmSentText(),
        privateText: createdPrivateText({
          organizerUrl: created.organizerUrl,
          participantUrl: created.participantUrl,
          dateSummary: created.dateSummary,
          timeSummary: created.timeSummary,
          durationSummary: created.durationSummary
        })
      };
    } catch {
      return { publicText: createFailureText() };
    }
  }

  if (decision.action.type === 'create_blocked') {
    return { publicText: createDisabledText() };
  }

  return { publicText: unsupportedText() };
}
