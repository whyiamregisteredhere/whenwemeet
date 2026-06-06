export type TelegramParsedUpdate = {
  updateId?: number;
  chatId?: number;
  threadId?: string;
  userId?: number;
  messageId?: number;
  chatType: 'private' | 'group' | 'supergroup' | 'channel' | 'unknown';
  text: string;
  replyText?: string;
};

export function parseTelegramUpdate(input: unknown): TelegramParsedUpdate {
  const root = typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : undefined;
  const message = root ? root.message : undefined;
  const chat = message && typeof message === 'object' ? (message as Record<string, unknown>).chat : undefined;
  const from = message && typeof message === 'object' ? (message as Record<string, unknown>).from : undefined;
  const reply = message && typeof message === 'object' ? (message as Record<string, unknown>).reply_to_message : undefined;
  const chatTypeRaw = chat && typeof chat === 'object' && typeof (chat as Record<string, unknown>).type === 'string' ? (chat as Record<string, unknown>).type as string : 'unknown';
  const chatType = ['private', 'group', 'supergroup', 'channel'].includes(chatTypeRaw) ? chatTypeRaw as TelegramParsedUpdate['chatType'] : 'unknown';
  return {
    updateId: root && typeof root.update_id === 'number' ? root.update_id as number : undefined,
    chatId: chat && typeof chat === 'object' && typeof (chat as Record<string, unknown>).id === 'number' ? (chat as Record<string, unknown>).id as number : undefined,
    threadId: message && typeof message === 'object' && typeof (message as Record<string, unknown>).message_thread_id === 'number'
      ? String((message as Record<string, unknown>).message_thread_id as number)
      : undefined,
    userId: from && typeof from === 'object' && typeof (from as Record<string, unknown>).id === 'number' ? (from as Record<string, unknown>).id as number : undefined,
    messageId: message && typeof message === 'object' && typeof (message as Record<string, unknown>).message_id === 'number' ? (message as Record<string, unknown>).message_id as number : undefined,
    chatType,
    text: message && typeof message === 'object' && typeof (message as Record<string, unknown>).text === 'string' ? (message as Record<string, unknown>).text as string : '',
    replyText: reply && typeof reply === 'object' && typeof (reply as Record<string, unknown>).text === 'string' ? (reply as Record<string, unknown>).text as string : undefined
  };
}
