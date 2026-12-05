// Shared Telegram helpers: Bot API calls, Mini App identity (initData), and the event card a
// group sees. See docs/TELEGRAM_BOT.md for the flow.

const encoder = new TextEncoder();
const INIT_DATA_MAX_AGE_S = 24 * 60 * 60;
const CARD_THROTTLE_MS = 10_000;

export function telegramEnabled(env) {
  return Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_WEBHOOK_SECRET && env.TELEGRAM_BOT_USERNAME);
}

/** Calls the Bot API. Returns the parsed `result`, or null on any failure (logged, never thrown). */
export async function tg(env, method, payload) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) {
      console.warn('telegram api error', method, response.status, data.description || '');
      return null;
    }
    return data.result ?? true;
  } catch (err) {
    console.warn('telegram api unreachable', method, err?.message || err);
    return null;
  }
}

async function hmac(key, message) {
  const cryptoKey = await crypto.subtle.importKey(
    'raw', typeof key === 'string' ? encoder.encode(key) : key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(message)));
}

const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Validates Mini App initData (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app)
 * and returns { user, startParam } or null. Never trust initData the client did not send whole.
 */
export async function verifyInitData(initData, botToken, nowMs = Date.now()) {
  if (typeof initData !== 'string' || !initData || initData.length > 4096 || !botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash') || '';
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  const checkString = [...params.entries()]
    .filter(([key]) => key !== 'hash')
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('\n');
  const secret = await hmac('WebAppData', botToken);
  const expected = toHex(await hmac(secret, checkString));
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ hash.charCodeAt(i);
  if (diff !== 0) return null;

  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || nowMs / 1000 - authDate > INIT_DATA_MAX_AGE_S) return null;
  let user;
  try { user = JSON.parse(params.get('user') || 'null'); } catch { user = null; }
  if (!user || !Number.isInteger(user.id)) return null;
  return { user, startParam: params.get('start_param') || '' };
}

export const miniAppLink = (env, param) => `https://t.me/${env.TELEGRAM_BOT_USERNAME}?startapp=${param}`;

function formatSlot(iso, timezone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(iso));
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${get('weekday')} ${get('day')} ${get('month')}, ${get('hour')}:${get('minute')}`;
}

/**
 * Who voted (in the order they joined) and the best slot so far (most "available", then
 * "if needed", then earliest).
 */
export async function eventStatus(env, eventId) {
  const [voterRows, best] = await Promise.all([
    env.DB.prepare(`
      SELECT p.name FROM participants p
      WHERE p.event_id = ? AND EXISTS (SELECT 1 FROM availability a WHERE a.participant_id = p.id)
      ORDER BY p.created_at, p.id
    `).bind(eventId).all(),
    env.DB.prepare(`
      SELECT a.slot_start_utc AS start,
        SUM(CASE WHEN a.vote_type = 'available' THEN 1 ELSE 0 END) AS yes,
        SUM(CASE WHEN a.vote_type = 'if_needed' THEN 1 ELSE 0 END) AS maybe
      FROM availability a JOIN participants p ON p.id = a.participant_id
      WHERE p.event_id = ? AND a.vote_type IN ('available', 'if_needed')
      GROUP BY a.slot_start_utc ORDER BY yes DESC, maybe DESC, a.slot_start_utc LIMIT 1
    `).bind(eventId).first(),
  ]);
  const names = (voterRows?.results || []).map((row) => String(row.name || '').trim());
  return { voters: names.length, names: names.filter(Boolean), best: best || null };
}

const NAMES_SHOWN = 6;

/** "Voted: Ann, Bob and 3 more". Names show who is in, which nudges whoever is not yet. */
export function votersLine(names) {
  if (!names?.length) return '';
  const shown = names.slice(0, NAMES_SHOWN).map((name) => name.slice(0, 24));
  const more = names.length - shown.length;
  return `Voted: ${shown.join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
}

/** Title line and status line of an event, as shown on its card and in /events. */
export function statusLines(event, status) {
  if (Number(event.is_locked) && event.locked_slot_start_utc) {
    return [`✅ ${event.title}`, `Final time: ${formatSlot(event.locked_slot_start_utc, event.event_timezone)}`];
  }
  if (Number(event.is_locked)) return [`✅ ${event.title}`, 'Voting is closed.'];
  const voted = status.voters === 1 ? '1 voted' : `${status.voters} voted`;
  return [`📅 ${event.title}`, status.best ? `${voted} · best so far: ${formatSlot(status.best.start, event.event_timezone)}` : voted];
}

/** Text and buttons of the card a group sees for one event. */
export function eventCard(env, event, status) {
  const origin = env.APP_ORIGIN || 'https://whenwemeet.io';
  const [title, state] = statusLines(event, status);
  const locked = Number(event.is_locked);
  const lines = locked
    ? [title, state]
    : [title, 'Tap Vote and mark when you are free. The best time shows up here.', state];
  // Anonymous events keep voters' names out of the group too.
  const voters = Number(event.anonymous_mode) ? '' : votersLine(status.names);
  if (voters && !locked) lines.push(voters);
  lines.push(`Times in ${event.event_timezone.replace(/_/g, ' ')}`, `${origin}/e/${event.slug}`);
  const buttons = locked
    ? [
      [{ text: '📆 Add to calendar', url: `${origin}/api/events/${event.slug}/ics` }],
      [{ text: 'Open', url: miniAppLink(env, `e_${event.slug}`) }, { text: '🔁 Plan the next one', url: miniAppLink(env, `n_${event.slug}`) }],
    ]
    : [[{ text: '🗳 Vote', url: miniAppLink(env, `e_${event.slug}`) }]];
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: buttons } };
}

/**
 * Re-renders an event's group card after votes or a lock. At most once per 10 s per event
 * (the conditional UPDATE is the throttle), unless `force`. Runs after the response is sent.
 */
export function refreshTelegramCard(context, eventId, { force = false, announce = false } = {}) {
  const { env } = context;
  if (!telegramEnabled(env)) return Promise.resolve();
  const task = (async () => {
    const nowIso = new Date().toISOString();
    const cutoff = new Date(Date.now() - CARD_THROTTLE_MS).toISOString();
    const claim = await env.DB.prepare(
      `UPDATE telegram_events SET card_updated_at = ? WHERE event_id = ?${force ? '' : ' AND (card_updated_at IS NULL OR card_updated_at < ?)'}`,
    ).bind(...(force ? [nowIso, eventId] : [nowIso, eventId, cutoff])).run();
    if (!claim?.meta?.changes) return;
    const link = await env.DB.prepare('SELECT chat_id, message_id FROM telegram_events WHERE event_id = ?').bind(eventId).first();
    const event = await env.DB.prepare(
      'SELECT id, slug, title, event_timezone, is_locked, locked_slot_start_utc, anonymous_mode FROM events WHERE id = ?',
    ).bind(eventId).first();
    if (!link || !event) return;
    const card = eventCard(env, event, await eventStatus(env, eventId));
    await tg(env, 'editMessageText', {
      chat_id: link.chat_id, message_id: link.message_id, text: card.text,
      reply_markup: card.reply_markup, link_preview_options: { is_disabled: true },
    });
    if (announce && event.locked_slot_start_utc) {
      await tg(env, 'sendMessage', {
        chat_id: link.chat_id,
        text: `✅ ${event.title}: ${formatSlot(event.locked_slot_start_utc, event.event_timezone)} (${event.event_timezone.replace(/_/g, ' ')})`,
        reply_parameters: { message_id: link.message_id, allow_sending_without_reply: true },
        reply_markup: { inline_keyboard: [[{ text: '📆 Add to calendar', url: `${env.APP_ORIGIN || 'https://whenwemeet.io'}/api/events/${event.slug}/ics` }]] },
      });
    }
  })().catch((err) => console.warn('telegram card refresh skipped', err?.message || err));
  if (typeof context.waitUntil === 'function') context.waitUntil(task);
  return task;
}
