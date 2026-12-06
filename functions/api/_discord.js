// Shared Discord helpers: request signatures, REST calls, and the event card a channel sees.
// Same flow as the Telegram group card (functions/api/_telegram.js); see docs/DISCORD_BOT.md.
import { eventStatus, statusLines, votersLine } from './_telegram.js';

const API = 'https://discord.com/api/v10';
const CARD_THROTTLE_MS = 10_000;
const SIGNATURE_MAX_AGE_S = 5 * 60;
const encoder = new TextEncoder();

export function discordEnabled(env) {
  return Boolean(env.DISCORD_APP_ID && env.DISCORD_PUBLIC_KEY && env.DISCORD_BOT_TOKEN);
}

const fromHex = (hex) => {
  if (typeof hex !== 'string' || !/^([0-9a-f]{2})+$/i.test(hex)) return null;
  return Uint8Array.from(hex.match(/../g), (byte) => parseInt(byte, 16));
};

/**
 * Checks Discord's Ed25519 signature over timestamp + raw body
 * (https://discord.com/developers/docs/interactions/overview#setting-up-an-endpoint-validating-security-request-headers).
 * Discord sends a few unsigned test requests when the endpoint URL is saved; those must fail.
 */
export async function verifyDiscordRequest(publicKeyHex, signatureHex, timestamp, rawBody, nowMs = Date.now()) {
  const key = fromHex(publicKeyHex);
  const signature = fromHex(signatureHex);
  if (!key || key.length !== 32 || !signature || signature.length !== 64 || !/^\d{1,12}$/.test(timestamp || '')) return false;
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > SIGNATURE_MAX_AGE_S) return false;
  try {
    const cryptoKey = await crypto.subtle.importKey('raw', key, { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, cryptoKey, signature, encoder.encode(timestamp + rawBody));
  } catch {
    return false;
  }
}

/** Calls the Discord REST API as the bot. Returns the parsed body, true, or null on failure (logged, never thrown). */
export async function discordApi(env, method, path, payload) {
  try {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'Content-Type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (!response.ok) {
      console.warn('discord api error', method, path.replace(/\d{6,}/g, ':id'), response.status);
      return null;
    }
    return response.status === 204 ? true : await response.json().catch(() => true);
  } catch (err) {
    console.warn('discord api unreachable', method, err?.message || err);
    return null;
  }
}

/** User text in a message: no Markdown (masked links, headings, spoilers), no mentions. */
export function escapeMarkdown(text) {
  return String(text ?? '').replace(/[\\*_`~|>#\[\]()<@:-]/g, (ch) => `\\${ch}`).replace(/\n/g, ' ');
}

// Mentions in bot messages must never ping anyone.
const NO_PINGS = { parse: [] };
const link = (label, url) => ({ type: 2, style: 5, label, url });
const row = (...buttons) => ({ type: 1, components: buttons });

/** The card a channel sees while its creator sets the event up. */
export function setupCard(title, creatorId) {
  return {
    content: `📅 **${escapeMarkdown(title)}**\n<@${creatorId}> is choosing the times. The vote link appears here when it is ready.`,
    allowed_mentions: NO_PINGS,
  };
}

/** Text and buttons of an event's card: the Telegram card's lines, Discord's buttons. */
export function eventCard(env, rawEvent, rawStatus) {
  const event = { ...rawEvent, title: escapeMarkdown(rawEvent.title) };
  const status = { ...rawStatus, names: (rawStatus.names || []).map(escapeMarkdown) };
  const origin = env.APP_ORIGIN || 'https://whenwemeet.io';
  const [title, state] = statusLines(event, status);
  const locked = Number(event.is_locked);
  const lines = locked
    ? [`**${title}**`, state]
    : [`**${title}**`, 'Tap Vote and mark when you are free. The best time shows up here.', state];
  // Anonymous events keep voters' names out of the channel too.
  const voters = Number(event.anonymous_mode) ? '' : votersLine(status.names);
  if (voters && !locked) lines.push(voters);
  lines.push(`Times in ${event.event_timezone.replace(/_/g, ' ')}`);
  const buttons = locked
    ? [link('📆 Add to calendar', `${origin}/api/events/${event.slug}/ics`), link('Open', `${origin}/e/${event.slug}`)]
    : [link('🗳 Vote', `${origin}/e/${event.slug}`)];
  return { content: lines.join('\n'), components: [row(...buttons)], allowed_mentions: NO_PINGS };
}

/**
 * Re-renders an event's channel card after votes or organizer changes. At most once per 10 s
 * per event (the conditional UPDATE is the throttle), unless `force`. Runs after the response.
 */
export function refreshDiscordCard(context, eventId, { force = false, announce = false } = {}) {
  const { env } = context;
  if (!discordEnabled(env)) return Promise.resolve();
  const task = (async () => {
    const nowIso = new Date().toISOString();
    const cutoff = new Date(Date.now() - CARD_THROTTLE_MS).toISOString();
    const claim = await env.DB.prepare(
      `UPDATE discord_events SET card_updated_at = ? WHERE event_id = ?${force ? '' : ' AND (card_updated_at IS NULL OR card_updated_at < ?)'}`,
    ).bind(...(force ? [nowIso, eventId] : [nowIso, eventId, cutoff])).run();
    if (!claim?.meta?.changes) return;
    const linked = await env.DB.prepare('SELECT channel_id, message_id FROM discord_events WHERE event_id = ?').bind(eventId).first();
    const event = await env.DB.prepare(
      'SELECT id, slug, title, event_timezone, is_locked, locked_slot_start_utc, anonymous_mode FROM events WHERE id = ?',
    ).bind(eventId).first();
    if (!linked || !event) return;
    const card = eventCard(env, event, await eventStatus(env, eventId));
    await discordApi(env, 'PATCH', `/channels/${linked.channel_id}/messages/${linked.message_id}`, card);
    if (announce && event.locked_slot_start_utc) {
      const [title, state] = statusLines({ ...event, title: escapeMarkdown(event.title) }, { voters: 0, names: [], best: null });
      await discordApi(env, 'POST', `/channels/${linked.channel_id}/messages`, {
        content: `**${title}**\n${state} (${event.event_timezone.replace(/_/g, ' ')})`,
        message_reference: { message_id: linked.message_id, fail_if_not_exists: false },
        components: [row(link('📆 Add to calendar', `${env.APP_ORIGIN || 'https://whenwemeet.io'}/api/events/${event.slug}/ics`))],
        allowed_mentions: NO_PINGS,
      });
    }
  })().catch((err) => console.warn('discord card refresh skipped', err?.message || err));
  if (typeof context.waitUntil === 'function') context.waitUntil(task);
  return task;
}
