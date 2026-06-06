export async function sendTelegramMessage(input: { token: string; chatId: number; text: string; replyToMessageId?: number; threadId?: string; apiBaseUrl?: string }): Promise<boolean> {
  if (!input.token) {
    return false;
  }
  const apiBaseUrl = (input.apiBaseUrl ?? 'https://api.telegram.org').replace(/\/+$/, '');
  const response = await fetch(`${apiBaseUrl}/bot${input.token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      chat_id: input.chatId,
      text: input.text,
      reply_to_message_id: input.replyToMessageId,
      message_thread_id: input.threadId ? Number(input.threadId) : undefined
    })
  });
  if (!response.ok) {
    throw new Error(`telegram_send_failed:${response.status}`);
  }
  return true;
}
