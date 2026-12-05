// POST /api/telegram/next — "Plan the next one" on a decided group card.
// Body: { init_data, slug }. Only the person who created the event may use it. Makes a copy
// one or more weeks later (same title, days, times and settings), posts its card as a reply to
// the old card, so it lands in the same forum topic, and answers like POST /api/events.
import { errorResponse, jsonResponse, parseJSON, now } from '../_helpers.js';
import { createEvent } from '../events.js';
import { recordUsage } from '../_usage.js';
import { shiftDay, todayIn } from '../_validate.js';
import { eventCard, telegramEnabled, tg, verifyInitData } from '../_telegram.js';
import { userOverCreateLimit } from './create.js';

const parseList = (json) => { try { const list = JSON.parse(json || '[]'); return Array.isArray(list) ? list : []; } catch { return []; } };

/**
 * The create body for the next round of `event`. One-time events move by whole weeks until
 * their first day is today or later; recurring events keep their weekdays.
 */
export function nextEventBody(event, slots, nowMs = Date.now()) {
  const body = {
    title: event.title,
    event_type: event.event_type,
    event_timezone: event.event_timezone,
    slot_duration_minutes: event.slot_duration_minutes,
    allow_if_needed: Boolean(Number(event.allow_if_needed)),
    anonymous_mode: Boolean(Number(event.anonymous_mode)),
    require_contact: Boolean(Number(event.require_contact)),
    contact_label: event.contact_label || '',
    require_comment: Boolean(Number(event.require_comment)),
    comment_label: event.comment_label || '',
    background_image_data_url: event.background_image_data_url || '',
    any_time: Boolean(Number(event.any_time)),
    daily_start_time: event.daily_start_time,
    daily_end_time: event.daily_end_time,
  };
  if (event.event_type === 'recurring') {
    body.recurring_weekdays = parseList(event.recurring_weekdays);
    if (!body.any_time) body.proposed_slots = slots.map((s) => ({ weekday: Number(s.day_key), time: s.time_key }));
    return body;
  }
  const today = todayIn(event.event_timezone, nowMs);
  let weeks = 1;
  while (shiftDay(event.start_date, 7 * weeks) < today) weeks += 1;
  const move = (day) => shiftDay(day, 7 * weeks);
  if (body.any_time) body.one_time_dates = parseList(event.one_time_dates).map(move);
  else if (slots.length) body.proposed_slots = slots.map((s) => ({ date: move(s.day_key), time: s.time_key }));
  else Object.assign(body, { start_date: move(event.start_date), end_date: move(event.end_date) });
  return body;
}

export async function onRequest(context) {
  const { request, env } = context;
  if (!telegramEnabled(env)) return errorResponse('Not found', 404, request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);
  let body;
  try { body = await parseJSON(request); } catch { return errorResponse('Invalid request body', 400, request); }

  const auth = await verifyInitData(body?.init_data, env.TELEGRAM_BOT_TOKEN);
  if (!auth) return errorResponse('Open this from Telegram', 401, request);
  const event = await env.DB.prepare(`
    SELECT e.*, t.chat_id AS tg_chat_id, t.message_id AS tg_message_id, t.creator_id AS tg_creator_id
    FROM events e JOIN telegram_events t ON t.event_id = e.id WHERE e.slug = ?
  `).bind(String(body.slug || '')).first();
  if (!event || event.tg_chat_id === null) return errorResponse('This event is not linked to a group.', 404, request);
  if (Number(event.tg_creator_id) !== auth.user.id) {
    return errorResponse('Only the person who created this event can plan the next one.', 403, request);
  }
  // One next event per card: the primary key of the claim below settles a double tap.
  const claimId = `n_${event.id}`;
  const already = 'The next one is already posted in the group.';
  if (await env.DB.prepare('SELECT 1 FROM telegram_setups WHERE id = ?').bind(claimId).first()) return errorResponse(already, 409, request);
  if (await userOverCreateLimit(env, auth.user.id)) return errorResponse('Rate limit exceeded', 429, request);
  const claim = await env.DB.prepare(
    'INSERT OR IGNORE INTO telegram_setups (id, chat_id, message_id, creator_id, title, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).bind(claimId, event.tg_chat_id, event.tg_message_id, auth.user.id, event.title, now()).run();
  if (!claim?.meta?.changes) return errorResponse(already, 409, request);
  const release = () => env.DB.prepare('DELETE FROM telegram_setups WHERE id = ?').bind(claimId).run();

  const { results: slots } = await env.DB.prepare(
    'SELECT day_key, time_key FROM event_slots WHERE event_id = ? ORDER BY slot_start_utc',
  ).bind(event.id).all();
  let created;
  try {
    created = await createEvent(env, nextEventBody(event, slots));
  } catch (err) {
    await release();
    throw err;
  }
  if (created.error) {
    await release();
    return errorResponse(created.error, created.status, request);
  }
  // A passcode is kept as its hash; carry it over as is.
  if (event.access_passcode_hash) {
    await env.DB.prepare('UPDATE events SET access_passcode_hash = ? WHERE id = ?').bind(event.access_passcode_hash, created.eventId).run();
  }

  const fresh = {
    id: created.eventId, slug: created.slug, title: created.title, event_timezone: created.event_timezone,
    is_locked: 0, locked_slot_start_utc: '', anonymous_mode: event.anonymous_mode,
  };
  const card = eventCard(env, fresh, { voters: 0, names: [], best: null });
  const posted = await tg(env, 'sendMessage', {
    chat_id: event.tg_chat_id,
    text: card.text,
    reply_markup: card.reply_markup,
    link_preview_options: { is_disabled: true },
    reply_parameters: { message_id: event.tg_message_id, allow_sending_without_reply: true },
  });
  await env.DB.prepare('INSERT INTO telegram_events (event_id, chat_id, message_id, creator_id, card_updated_at) VALUES (?, ?, ?, ?, ?)')
    .bind(created.eventId, posted?.message_id ? event.tg_chat_id : null, posted?.message_id ?? null, auth.user.id, now()).run();
  recordUsage(context, { counts: { events_created: 1, events_created_telegram: 1 }, eventId: created.eventId, title: created.title });

  return jsonResponse({
    id: created.eventId,
    slug: created.slug,
    organizer_token: created.organizerToken,
    url: `${env.APP_ORIGIN || 'https://whenwemeet.io'}/e/${created.slug}`,
    posted_to_group: Boolean(posted?.message_id),
    event: { id: created.eventId, slug: created.slug, title: created.title, event_type: created.eventType, event_timezone: created.event_timezone, created_at: created.createdAt },
  }, 201, request);
}
