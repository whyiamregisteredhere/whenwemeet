// GET /api/events/:slug/long-poll?since_revision=N&timeout_ms=M
//
// Contract (shared with the Go backend and frontend/src/hooks/useEventData.ts):
//   response: { updated: boolean, revision: number, client_hint_retry_ms, client_hint_timeout_ms }
// `revision` is a fingerprint of everything a viewer can see change (participants, names,
// votes and vote types, lock state, which days are offered). The request is held server-side, re-checking every few
// seconds, so idle viewers cost a handful of requests per minute instead of a tight loop.
import { handleOptions, jsonResponse, errorResponse } from '../../_helpers.js';

const CHECK_INTERVAL_MS = 2500;
const MAX_HOLD_MS = 20_000;
const DEFAULT_HOLD_MS = 15_000;

// 31-bit FNV-1a, so the revision is a positive integer that fits a JS number exactly.
export function fingerprint(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return ((hash >>> 1) || 1);
}

export async function eventRevision(env, eventId) {
  const [event, participants, votes, locked] = await Promise.all([
    env.DB.prepare('SELECT title, is_locked, locked_slot_start_utc, one_time_dates, recurring_weekdays FROM events WHERE id = ?').bind(eventId).first(),
    env.DB.prepare('SELECT id, name, timezone FROM participants WHERE event_id = ? ORDER BY id').bind(eventId).all(),
    env.DB.prepare(
      `SELECT a.participant_id, a.slot_start_utc, a.vote_type
         FROM availability a JOIN participants p ON p.id = a.participant_id
        WHERE p.event_id = ?
        ORDER BY a.participant_id, a.slot_start_utc`
    ).bind(eventId).all(),
    env.DB.prepare('SELECT slot_start_utc FROM event_locked_slots WHERE event_id = ? ORDER BY slot_start_utc').bind(eventId).all(),
  ]);
  if (!event) return null;
  const parts = [
    `e:${event.title}|${event.is_locked}|${event.locked_slot_start_utc || ''}|${event.one_time_dates || ''}|${event.recurring_weekdays || ''}`,
    ...participants.results.map((p) => `p:${p.id}|${p.name}|${p.timezone}`),
    ...votes.results.map((v) => `v:${v.participant_id}|${v.slot_start_utc}|${v.vote_type}`),
    ...locked.results.map((l) => `l:${l.slot_start_utc}`),
  ];
  return fingerprint(parts.join('\n'));
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'GET') return errorResponse('Method not allowed', 405, request);

  const url = new URL(request.url);
  const since = Number.parseInt(url.searchParams.get('since_revision') || '0', 10) || 0;
  const requested = Number.parseInt(url.searchParams.get('timeout_ms') || String(DEFAULT_HOLD_MS), 10);
  const holdMs = Math.min(MAX_HOLD_MS, Math.max(0, Number.isFinite(requested) ? requested : DEFAULT_HOLD_MS));

  const event = await env.DB.prepare('SELECT id FROM events WHERE slug = ?').bind(params.slug).first();
  if (!event) return errorResponse('Event not found', 404, request);

  const reply = (revision) => jsonResponse({
    updated: since !== 0 && revision !== since,
    revision,
    client_hint_retry_ms: CHECK_INTERVAL_MS,
    client_hint_timeout_ms: MAX_HOLD_MS,
  }, 200, request);

  let revision = await eventRevision(env, event.id);
  if (revision === null) return errorResponse('Event not found', 404, request);
  // First poll (no baseline yet) or something already changed: answer immediately.
  if (since === 0 || revision !== since) return reply(revision);

  const deadline = Date.now() + holdMs;
  while (Date.now() + CHECK_INTERVAL_MS <= deadline) {
    if (request.signal?.aborted) break;
    await sleep(CHECK_INTERVAL_MS);
    revision = await eventRevision(env, event.id);
    if (revision === null) return errorResponse('Event not found', 404, request);
    if (revision !== since) break;
  }
  return reply(revision);
}
