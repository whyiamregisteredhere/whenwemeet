// POST /api/telegram — Telegram bot webhook. In a private chat the bot asks three short
// questions (what, which days, what times), creates the event and replies with the share link
// and the organizer link. Disabled (404) until TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET
// are set; see docs/TELEGRAM_BOT.md.
//
// Only the current step of an unfinished conversation is stored (telegram_drafts), plus the
// user's timezone so it is asked once. Organizer tokens are sent to the user, never stored.
import { constantTimeEqual, now } from './_helpers.js';
import { createEvent, CREATE_RATE_LIMIT_WINDOWS } from './events.js';
import { schedulePurge } from './_retention.js';
import { recordUsage } from './_usage.js';
import { LIMITS, isValidTimezone, todayIn } from './_validate.js';

const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Same limits as web creates, but counted in the user's D1 row: KV allows only 1,000 writes a
 * day on the free tier, and running out would switch off rate limiting for the whole site.
 * Returns the updated list of recent create times, or null when over a limit.
 */
export function allowCreate(recentJson, nowMs = Date.now()) {
  let recent = [];
  try { recent = JSON.parse(recentJson || '[]').filter((ms) => Number.isFinite(ms) && nowMs - ms < DAY_MS); } catch { recent = []; }
  for (const { maxRequests, windowMs } of CREATE_RATE_LIMIT_WINDOWS) {
    if (recent.filter((ms) => nowMs - ms < windowMs).length >= maxRequests) return null;
  }
  return [...recent, nowMs];
}

// Timezone buttons offered on first use, picked by the Telegram app language.
const TIMEZONES_BY_LANGUAGE = {
  uk: ['Europe/Kyiv'],
  pl: ['Europe/Warsaw'],
  de: ['Europe/Berlin'],
  fr: ['Europe/Paris'],
  es: ['Europe/Madrid', 'America/Mexico_City'],
  pt: ['America/Sao_Paulo', 'Europe/Lisbon'],
  hi: ['Asia/Kolkata'],
  zh: ['Asia/Shanghai'],
};
const COMMON_TIMEZONES = ['America/New_York', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin'];

const HELP_TEXT =
  'I create a whenwemeet.io event: you pick the days and times, share one link, and everyone taps when they are free. ' +
  'No signup.\n\n/new create an event\n/timezone change your timezone\n/cancel stop creating\n/deletemydata delete what I store about you';

export const DAY_CHOICES = {
  next7: 'Next 7 days',
  workweek: 'Next work week',
  weekend: 'This weekend',
};

export const TIME_CHOICES = {
  morning: { label: 'Morning 9–12', start: '09:00', end: '12:00' },
  afternoon: { label: 'Afternoon 12–17', start: '12:00', end: '17:00' },
  evening: { label: 'Evening 17–21', start: '17:00', end: '21:00' },
  daytime: { label: 'Daytime 9–17', start: '09:00', end: '17:00' },
  allday: { label: 'Any time 8–22', start: '08:00', end: '22:00' },
};

function shiftDay(day, offset) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
}

/** Dates (YYYY-MM-DD, in the organizer's timezone) for a day choice. */
export function datesFor(choice, timezone, nowMs = Date.now()) {
  const today = todayIn(timezone, nowMs);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const range = (from, count) => Array.from({ length: count }, (_, i) => shiftDay(from, i));
  if (choice === 'next7') return range(today, 7);
  if (choice === 'workweek') return range(shiftDay(today, ((8 - weekday) % 7) || 7), 5); // next Monday
  if (choice === 'weekend') {
    if (weekday === 0) return [today];
    return range(shiftDay(today, 6 - weekday), 2); // Saturday (today if it is Saturday) and Sunday
  }
  return [];
}

function timezoneButtons(languageCode) {
  const language = String(languageCode || '').slice(0, 2).toLowerCase();
  const zones = [...new Set([...(TIMEZONES_BY_LANGUAGE[language] || []), ...COMMON_TIMEZONES])].slice(0, 6);
  return zones.map((zone) => [{ text: zone.replace(/_/g, ' '), callback_data: `z:${zone}` }]);
}

async function telegram(env, method, payload) {
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) console.warn('telegram api error', method, response.status);
  return response;
}

const send = (env, chatId, text, buttons) =>
  telegram(env, 'sendMessage', {
    chat_id: chatId,
    text,
    link_preview_options: { is_disabled: true },
    ...(buttons ? { reply_markup: { inline_keyboard: buttons } } : {}),
  });

async function loadDraft(env, userId) {
  return env.DB.prepare('SELECT user_id, step, title, dates, timezone, creates, updated_at FROM telegram_drafts WHERE user_id = ?')
    .bind(userId).first();
}

async function saveDraft(env, userId, draft) {
  await env.DB.prepare(`
    INSERT INTO telegram_drafts (user_id, step, title, dates, timezone, creates, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET step = excluded.step, title = excluded.title, dates = excluded.dates,
      timezone = excluded.timezone, creates = excluded.creates, updated_at = excluded.updated_at
  `).bind(userId, draft.step, draft.title || '', draft.dates || '', draft.timezone || '', draft.creates || '[]', now()).run();
}

async function askDays(env, chatId) {
  await send(env, chatId, 'Which days?', Object.entries(DAY_CHOICES).map(([key, text]) => [{ text, callback_data: `d:${key}` }]));
}

async function askTimes(env, chatId) {
  await send(env, chatId, 'What times?', Object.entries(TIME_CHOICES).map(([key, c]) => [{ text: c.label, callback_data: `t:${key}` }]));
}

async function askTimezone(env, chatId, languageCode) {
  await send(
    env,
    chatId,
    'First, your timezone? Tap one, or type it like Europe/Kyiv. I will remember it (change it with /timezone).',
    timezoneButtons(languageCode),
  );
}

async function startConversation(env, chatId, userId, existing) {
  await saveDraft(env, userId, { step: 'title', timezone: existing?.timezone, creates: existing?.creates });
  await send(env, chatId, 'What is the event? Send a short title, like "Team lunch".');
}

async function finish(context, chatId, userId, draft, timeChoice) {
  const { env } = context;
  const creates = allowCreate(draft.creates);
  if (!creates) {
    await saveDraft(env, userId, { ...draft, step: 'times' });
    await send(env, chatId, 'You are creating events too quickly. Wait a minute, then tap a time again.');
    return;
  }
  const dates = JSON.parse(draft.dates || '[]');
  const times = TIME_CHOICES[timeChoice];
  const created = await createEvent(env, {
    title: draft.title,
    event_type: 'one_time',
    event_timezone: draft.timezone,
    slot_duration_minutes: 30,
    allow_if_needed: true,
    any_time: true,
    one_time_dates: dates,
    start_date: dates[0],
    end_date: dates[dates.length - 1],
    daily_start_time: times.start,
    daily_end_time: times.end,
  });
  if (created.error) {
    await saveDraft(env, userId, { step: 'idle', timezone: draft.timezone, creates: JSON.stringify(creates) });
    await send(env, chatId, `Sorry, that did not work (${created.error}). Send /new to try again.`);
    return;
  }
  await saveDraft(env, userId, { step: 'idle', timezone: draft.timezone, creates: JSON.stringify(creates) });
  schedulePurge(context);
  recordUsage(context, { counts: { events_created: 1, events_created_telegram: 1 }, eventId: created.eventId, title: created.title });

  const origin = env.APP_ORIGIN || 'https://whenwemeet.io';
  const shareUrl = `${origin}/e/${created.slug}`;
  const organizerUrl = `${origin}/restore/${created.slug}#token=${created.organizerToken}`;
  const invite = `Vote on times for "${created.title}"`;
  await send(
    env,
    chatId,
    `"${created.title}" is ready.\n\nSend this link to everyone:\n${shareUrl}\n\n` +
      `Your organizer link (keep it private, it lets you close voting and pick the time):\n${organizerUrl}`,
    [
      [{ text: 'Share to a chat', url: `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(invite)}` }],
      [{ text: 'Open as organizer', url: organizerUrl }],
    ],
  );
}

async function onMessage(context, message) {
  const { env } = context;
  const chatId = message.chat?.id;
  const userId = message.from?.id;
  const text = typeof message.text === 'string' ? message.text.trim() : '';
  if (!chatId || !userId || !text) return;

  if (message.chat.type !== 'private') {
    // Group chats: keep organizer links out of the group. Only answer an explicit command.
    if (/^\/(new|start)(@\w+)?\b/.test(text)) {
      const username = env.TELEGRAM_BOT_USERNAME;
      await send(
        env,
        chatId,
        'Message me privately to create an event, then share the link here.',
        username ? [[{ text: 'Create event', url: `https://t.me/${username}?start=new` }]] : undefined,
      );
    }
    return;
  }

  const draft = await loadDraft(env, userId);
  const command = text.startsWith('/') ? text.split(/[\s@]/)[0].toLowerCase() : '';

  if (command === '/timezone') {
    await saveDraft(env, userId, { step: 'timezone', timezone: draft?.timezone, creates: draft?.creates });
    await askTimezone(env, chatId, message.from.language_code);
    return;
  }
  if (command === '/help') {
    await send(env, chatId, HELP_TEXT);
    return;
  }
  if (command === '/deletemydata') {
    await env.DB.prepare('DELETE FROM telegram_drafts WHERE user_id = ?').bind(userId).run();
    await send(env, chatId, 'Done: I deleted your timezone and any unfinished event. Events you created stay online until they expire; delete one from its organizer page.');
    return;
  }
  if (command === '/cancel') {
    await saveDraft(env, userId, { step: 'idle', timezone: draft?.timezone, creates: draft?.creates });
    await send(env, chatId, 'Cancelled. Send /new to create an event.');
    return;
  }
  if (command === '/start' || command === '/new') {
    await startConversation(env, chatId, userId, draft);
    return;
  }
  if (command) {
    await send(env, chatId, HELP_TEXT);
    return;
  }

  const fresh = draft && Date.now() - Date.parse(draft.updated_at) < DRAFT_TTL_MS;
  if (draft?.step === 'timezone') {
    if (!isValidTimezone(text)) {
      await send(env, chatId, 'I do not know that timezone. Type it like Europe/Kyiv or America/New_York.');
      return;
    }
    await saveDraft(env, userId, { ...draft, step: draft.title ? 'days' : 'idle', timezone: text });
    if (draft.title) await askDays(env, chatId);
    else await send(env, chatId, `Timezone set to ${text}. Send /new to create an event.`);
    return;
  }
  if (!fresh || draft.step !== 'title') {
    await send(env, chatId, 'Send /new to create an event.');
    return;
  }

  const title = text.slice(0, LIMITS.MAX_TITLE);
  if (!draft.timezone) {
    await saveDraft(env, userId, { step: 'timezone', title, creates: draft?.creates });
    await askTimezone(env, chatId, message.from.language_code);
    return;
  }
  await saveDraft(env, userId, { ...draft, step: 'days', title });
  await askDays(env, chatId);
}

async function onCallback(context, callback) {
  const { env } = context;
  const chatId = callback.message?.chat?.id;
  const userId = callback.from?.id;
  const data = String(callback.data || '');
  // Stop the button's loading spinner whatever happens next.
  await telegram(env, 'answerCallbackQuery', { callback_query_id: callback.id });
  if (!chatId || !userId || callback.message.chat.type !== 'private') return;

  const draft = await loadDraft(env, userId);
  const fresh = draft && Date.now() - Date.parse(draft.updated_at) < DRAFT_TTL_MS;
  const [kind, value] = [data.slice(0, 1), data.slice(2)];

  if (kind === 'z' && draft?.step === 'timezone' && isValidTimezone(value)) {
    await saveDraft(env, userId, { ...draft, step: draft.title ? 'days' : 'idle', timezone: value });
    if (draft.title) await askDays(env, chatId);
    else await send(env, chatId, `Timezone set to ${value}. Send /new to create an event.`);
    return;
  }
  if (kind === 'd' && fresh && draft.step === 'days' && DAY_CHOICES[value]) {
    await saveDraft(env, userId, { ...draft, step: 'times', dates: JSON.stringify(datesFor(value, draft.timezone)) });
    await askTimes(env, chatId);
    return;
  }
  if (kind === 't' && fresh && draft.step === 'times' && TIME_CHOICES[value]) {
    // Mark the draft used first, so a double tap cannot create two events.
    await saveDraft(env, userId, { ...draft, step: 'creating' });
    await finish(context, chatId, userId, draft, value);
    return;
  }
  await send(env, chatId, 'That button has expired. Send /new to start again.');
}

export async function onRequest(context) {
  const { request, env } = context;
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET) {
    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
  if (!constantTimeEqual(secret, env.TELEGRAM_WEBHOOK_SECRET)) return new Response('Forbidden', { status: 403 });

  let update;
  try {
    update = await request.json();
  } catch {
    return new Response('ok');
  }
  // Always answer 200: Telegram retries anything else, which could repeat a create.
  try {
    if (update.message) await onMessage(context, update.message);
    else if (update.callback_query) await onCallback(context, update.callback_query);
  } catch (err) {
    console.error('telegram update failed', err);
  }
  return new Response('ok');
}
