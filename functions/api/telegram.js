// POST /api/telegram — Telegram bot webhook (docs/TELEGRAM_BOT.md).
//
// In a group: `/whenwemeet Friday dinner` posts a card with a "Set up" button. It opens the
// whenwemeet.io create form as a Mini App; only the person who typed the command can use it.
// When they create the event (POST /api/telegram/create), the same card becomes the event card
// with a Vote button, updates as people vote, and announces the final time. `/events` lists
// the group's events. In a private chat, /start offers the form and "Add to a group".
//
// Off (404) until TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and TELEGRAM_BOT_USERNAME are set.
import { constantTimeEqual, generateToken, now } from './_helpers.js';
import { LIMITS } from './_validate.js';
import { eventStatus, miniAppLink, statusLines, telegramEnabled, tg } from './_telegram.js';

const SETUP_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const EVENTS_LISTED = 10;

const GROUP_HELP =
  'Plan a time with this group:\n/whenwemeet Friday dinner\n\n' +
  'I post a card, you pick the days and times, everyone taps when they are free, and the best time shows up on the card.\n' +
  '/events lists this group\'s events.';

function commandOf(text, username) {
  const match = /^\/([a-z_]+)(?:@(\w+))?(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if (!match) return null;
  // In groups, a command addressed to another bot is not ours.
  if (match[2] && username && match[2].toLowerCase() !== username.toLowerCase()) return null;
  return { name: match[1].toLowerCase(), arg: (match[3] || '').trim() };
}

const send = (env, chatId, text, buttons, extra = {}) =>
  tg(env, 'sendMessage', {
    chat_id: chatId,
    text,
    link_preview_options: { is_disabled: true },
    ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}),
    ...extra,
  });

/** Replies stay in the forum topic the command came from (and quote it, like a person would). */
const replyTo = (message) => ({
  reply_parameters: { message_id: message.message_id, allow_sending_without_reply: true },
  ...(message.is_topic_message && message.message_thread_id ? { message_thread_id: message.message_thread_id } : {}),
});

async function startSetup(env, message, title) {
  const chatId = message.chat.id;
  const creator = message.from;
  const cleanTitle = title.slice(0, LIMITS.MAX_TITLE);
  const id = generateToken().replace(/[^A-Za-z0-9]/g, '').slice(0, 24);
  const name = creator.first_name || 'You';
  const card = await send(
    env,
    chatId,
    `📅 ${cleanTitle || 'New event'}\n${name}, tap Set up to pick the days and times.`,
    [[{ text: 'Set up ▸', url: miniAppLink(env, `s_${id}`) }]],
    replyTo(message),
  );
  if (!card?.message_id) return;
  await env.DB.prepare(
    'INSERT INTO telegram_setups (id, chat_id, message_id, creator_id, title, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).bind(id, chatId, card.message_id, creator.id, cleanTitle, now()).run();
  // Old setups nobody finished: a cheap indexed delete, at most a handful of rows.
  await env.DB.prepare('DELETE FROM telegram_setups WHERE created_at < ?')
    .bind(new Date(Date.now() - SETUP_TTL_MS).toISOString()).run();
}

async function listEvents(env, message) {
  const chatId = message.chat.id;
  const { results } = await env.DB.prepare(`
    SELECT e.id, e.slug, e.title, e.event_timezone, e.is_locked, e.locked_slot_start_utc
    FROM telegram_events t JOIN events e ON e.id = t.event_id
    WHERE t.chat_id = ? ORDER BY e.created_at DESC LIMIT ?
  `).bind(chatId, EVENTS_LISTED).all();
  if (!results.length) {
    await send(env, chatId, 'No events in this group yet.\nStart one: /whenwemeet Friday dinner', null, replyTo(message));
    return;
  }
  const lines = [];
  const buttons = [];
  for (const event of results) {
    lines.push(statusLines(event, await eventStatus(env, event.id)).join('\n'));
    buttons.push([{ text: event.title.slice(0, 60), url: miniAppLink(env, `e_${event.slug}`) }]);
  }
  await send(env, chatId, lines.join('\n\n'), buttons, replyTo(message));
}

async function onGroupMessage(env, message, command) {
  if (command.name === 'whenwemeet') return startSetup(env, message, command.arg);
  if (command.name === 'events') return listEvents(env, message);
  if (command.name === 'start' || command.name === 'help') return send(env, message.chat.id, GROUP_HELP, null, replyTo(message));
}

async function onPrivateMessage(env, message, command) {
  const chatId = message.chat.id;
  const origin = env.APP_ORIGIN || 'https://whenwemeet.io';
  if (command?.name === 'deletemydata') {
    // Events stay (they belong to everyone who voted); only the link to this Telegram user goes.
    await env.DB.batch([
      env.DB.prepare('UPDATE telegram_events SET creator_id = 0 WHERE creator_id = ?').bind(message.from.id),
      env.DB.prepare('DELETE FROM telegram_setups WHERE creator_id = ?').bind(message.from.id),
    ]);
    await send(env, chatId, 'Done: your Telegram account is no longer linked to any event. The events stay until they expire; delete one from its organizer page.');
    return;
  }
  await send(
    env,
    chatId,
    'whenwemeet.io finds a time that works for everyone. No signup.\n\n' +
      'In a group: add me, then type /whenwemeet Friday dinner.\nHere: tap Create event and share the link.',
    [
      [{ text: '📅 Create event', web_app: { url: `${origin}/?tg=private` } }],
      [{ text: '➕ Add to a group', url: `https://t.me/${env.TELEGRAM_BOT_USERNAME}?startgroup=start` }],
    ],
  );
}

export async function onRequest(context) {
  const { request, env } = context;
  if (!telegramEnabled(env)) {
    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
  if (!constantTimeEqual(secret, env.TELEGRAM_WEBHOOK_SECRET)) return new Response('Forbidden', { status: 403 });

  let update;
  try { update = await request.json(); } catch { return new Response('ok'); }
  // Always answer 200 after the secret check: Telegram retries anything else.
  try {
    const message = update.message;
    if (message?.chat && message.from && typeof message.text === 'string') {
      const command = commandOf(message.text, env.TELEGRAM_BOT_USERNAME);
      if (message.chat.type === 'private') await onPrivateMessage(env, message, command);
      else if (command) await onGroupMessage(env, message, command);
    }
  } catch (err) {
    console.error('telegram update failed', err);
  }
  return new Response('ok');
}
