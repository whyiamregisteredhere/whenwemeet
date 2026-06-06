export type TelegramParsedUpdate = {
  chatId?: number;
  userId?: number;
  messageId?: number;
  chatType: 'private' | 'group' | 'supergroup' | 'channel' | 'unknown';
  text: string;
};

export function parseTelegramUpdate(input: unknown): TelegramParsedUpdate {
  const message = typeof input === 'object' && input !== null ? (input as Record<string, unknown>).message : undefined;
  const chat = message && typeof message === 'object' ? (message as Record<string, unknown>).chat : undefined;
  const from = message && typeof message === 'object' ? (message as Record<string, unknown>).from : undefined;
  const chatTypeRaw = chat && typeof chat === 'object' && typeof (chat as Record<string, unknown>).type === 'string' ? (chat as Record<string, unknown>).type as string : 'unknown';
  const chatType = ['private', 'group', 'supergroup', 'channel'].includes(chatTypeRaw) ? chatTypeRaw as TelegramParsedUpdate['chatType'] : 'unknown';
  return {
    chatId: chat && typeof chat === 'object' && typeof (chat as Record<string, unknown>).id === 'number' ? (chat as Record<string, unknown>).id as number : undefined,
    userId: from && typeof from === 'object' && typeof (from as Record<string, unknown>).id === 'number' ? (from as Record<string, unknown>).id as number : undefined,
    messageId: message && typeof message === 'object' && typeof (message as Record<string, unknown>).message_id === 'number' ? (message as Record<string, unknown>).message_id as number : undefined,
    chatType,
    text: message && typeof message === 'object' && typeof (message as Record<string, unknown>).text === 'string' ? (message as Record<string, unknown>).text as string : ''
  };
}
