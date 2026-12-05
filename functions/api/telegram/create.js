// POST /api/telegram/create — create an event from the Mini App.
// Body: the same fields as POST /api/events, plus init_data (Telegram identity) and, when the
// form was opened from a group card, setup_id. The group card then becomes the event card.
// Answers like POST /api/events.
import { errorResponse, jsonResponse, parseJSON, now } from '../_helpers.js';
import { createEvent, CREATE_RATE_LIMIT_WINDOWS } from '../events.js';
import { schedulePurge } from '../_retention.js';
import { recordUsage } from '../_usage.js';
import { refreshTelegramCard, telegramEnabled } from '../_telegram.js';
import { loadSetupFor } from './setup.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Same windows as web creates, counted per Telegram user from the events they created (D1),
 * not KV: the free tier allows only 1,000 KV writes a day.
 */
export function overCreateLimit(createdAtList, nowMs = Date.now()) {
  const times = createdAtList.map((iso) => Date.parse(iso)).filter(Number.isFinite);
  return CREATE_RATE_LIMIT_WINDOWS.some(({ maxRequests, windowMs }) =>
    times.filter((ms) => nowMs - ms < windowMs).length >= maxRequests);
}

/** True when this Telegram user has created too many events lately (any group, any way). */
export async function userOverCreateLimit(env, userId) {
  const { results } = await env.DB.prepare(`
    SELECT e.created_at FROM telegram_events t JOIN events e ON e.id = t.event_id
    WHERE t.creator_id = ? AND e.created_at > ?
  `).bind(userId, new Date(Date.now() - DAY_MS).toISOString()).all();
  return overCreateLimit(results.map((r) => r.created_at));
}

export async function onRequest(context) {
  const { request, env } = context;
  if (!telegramEnabled(env)) return errorResponse('Not found', 404, request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);
  let body;
  try { body = await parseJSON(request); } catch { return errorResponse('Invalid or oversized request body', 400, request); }

  const loaded = await loadSetupFor(env, body);
  if (loaded.error) return errorResponse(loaded.error, loaded.status, request);
  const { auth, setup } = loaded;

  if (await userOverCreateLimit(env, auth.user.id)) return errorResponse('Rate limit exceeded', 429, request);

  // Claim the card first, so a double tap on Create cannot make two events for one card.
  if (setup) {
    const claim = await env.DB.prepare('DELETE FROM telegram_setups WHERE id = ?').bind(setup.id).run();
    if (!claim?.meta?.changes) return errorResponse('This card was already used.', 409, request);
  }
  const restoreSetup = () => setup && env.DB.prepare(
    'INSERT OR IGNORE INTO telegram_setups (id, chat_id, message_id, creator_id, title, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).bind(setup.id, setup.chat_id, setup.message_id, setup.creator_id, setup.title, now()).run();

  // The Mini App form is the website's form: same fields, minus web-only ones.
  const { init_data: _initData, setup_id: _setupId, custom_slug: _slug, turnstile_token: _turnstile, ...fields } = body;
  let created;
  try {
    created = await createEvent(env, fields);
  } catch (err) {
    await restoreSetup();
    throw err;
  }
  if (created.error) {
    await restoreSetup();
    return errorResponse(created.error, created.status, request);
  }

  await env.DB.prepare('INSERT INTO telegram_events (event_id, chat_id, message_id, creator_id) VALUES (?, ?, ?, ?)')
    .bind(created.eventId, setup?.chat_id ?? null, setup?.message_id ?? null, auth.user.id).run();

  if (setup) refreshTelegramCard(context, created.eventId, { force: true });
  schedulePurge(context);
  recordUsage(context, { counts: { events_created: 1, events_created_telegram: 1 }, eventId: created.eventId, title: created.title });

  return jsonResponse({
    id: created.eventId,
    slug: created.slug,
    organizer_token: created.organizerToken,
    url: `${env.APP_ORIGIN || 'https://whenwemeet.io'}/e/${created.slug}`,
    posted_to_group: Boolean(setup),
    event: {
      id: created.eventId,
      slug: created.slug,
      title: created.title,
      event_type: created.eventType,
      event_timezone: created.event_timezone,
      created_at: created.createdAt ?? now(),
    },
  }, 201, request);
}
