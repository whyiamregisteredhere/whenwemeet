export async function sendTelegramMessage(input: { token: string; chatId: number; text: string; replyToMessageId?: number }): Promise<boolean> {
  if (!input.token) {
    return false;
  }
  const response = await fetch(`https://api.telegram.org/bot${input.token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      chat_id: input.chatId,
      text: input.text,
      reply_to_message_id: input.replyToMessageId
    })
  });
  if (!response.ok) {
    throw new Error(`telegram_send_failed:${response.status}`);
  }
  return true;
}
