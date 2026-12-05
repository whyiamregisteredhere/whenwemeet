// POST/PUT /api/events/:slug/lock — Finalize event (lock in a time)
import {
  handleOptions, jsonResponse, errorResponse, uuid,
  getOrganizerToken, verifyOrganizerToken, parseJSON, now,
} from '../../_helpers.js';
import { recordUsage } from '../../_usage.js';
import { refreshTelegramCard } from '../../_telegram.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);

  const slug = params.slug;
  const orgToken = getOrganizerToken(request, slug);
  if (!(await verifyOrganizerToken(env, slug, orgToken)))
    return errorResponse('Unauthorized', 401, request);

  if (request.method === 'POST') return lockEvent(context, slug);
  if (request.method === 'PUT') return updateLockedSlots(context, slug);
  return errorResponse('Method not allowed', 405, request);
}

async function lockEvent(context, slug) {
  const { env, request } = context;
  const event = await env.DB.prepare('SELECT * FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid request body', 400, request); }

  const checked = await normalizeLockedSlots(env, event.id, body);
  if (checked.error) return errorResponse(checked.error, 400, request);
  const slotsToLock = checked.value;

  const firstSlot = slotsToLock[0];

  const statements = [
    env.DB.prepare(`
      UPDATE events SET is_locked = 1, locked_slot_start_utc = ?, locked_slot_end_utc = ? WHERE slug = ?
    `).bind(firstSlot?.slot_start_utc || null, firstSlot?.slot_end_utc || null, slug),
    env.DB.prepare('DELETE FROM event_locked_slots WHERE event_id = ?').bind(event.id),
  ];

  // Insert all locked slots
  for (const s of slotsToLock) {
    statements.push(
      env.DB.prepare(`
        INSERT INTO event_locked_slots (event_id, slot_start_utc, slot_end_utc)
        VALUES (?, ?, ?)
      `).bind(event.id, s.slot_start_utc, s.slot_end_utc)
    );
  }

  await env.DB.batch(statements);
  if (!Number(event.is_locked)) {
    recordUsage(context, { counts: { events_closed: 1 }, eventId: event.id, title: event.title });
  }
  // Groups that planned this in Telegram see the final time on the card and in a new message.
  refreshTelegramCard(context, event.id, { force: true, announce: true });

  return jsonResponse({
    ok: true,
    is_locked: true,
    locked_slots: slotsToLock,
  }, 200, request);
}

async function updateLockedSlots(context, slug) {
  const { env, request } = context;
  const event = await env.DB.prepare('SELECT * FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);
  if (!event.is_locked) return errorResponse('Event is not locked', 400, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid request body', 400, request); }

  const checked = await normalizeLockedSlots(env, event.id, body);
  if (checked.error) return errorResponse(checked.error, 400, request);
  const slotsToLock = checked.value;

  const firstSlot = slotsToLock[0];

  const statements = [
    env.DB.prepare(`
      UPDATE events SET locked_slot_start_utc = ?, locked_slot_end_utc = ? WHERE slug = ?
    `).bind(firstSlot?.slot_start_utc || null, firstSlot?.slot_end_utc || null, slug),
    env.DB.prepare('DELETE FROM event_locked_slots WHERE event_id = ?').bind(event.id),
  ];

  for (const s of slotsToLock) {
    statements.push(
      env.DB.prepare(`
        INSERT INTO event_locked_slots (event_id, slot_start_utc, slot_end_utc)
        VALUES (?, ?, ?)
      `).bind(event.id, s.slot_start_utc, s.slot_end_utc)
    );
  }

  await env.DB.batch(statements);

  refreshTelegramCard(context, event.id, { force: true, announce: true });
  return jsonResponse({ ok: true, locked_slots: slotsToLock }, 200, request);
}

function canonicalTime(value) {
  if (typeof value !== 'string' || !value) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/**
 * Turns a lock payload into the event's own slots. Returns { value } or { error }.
 * Accepts `slots: [{ slot_start_utc, slot_end_utc }, ...]` or
 * `slot_start_utc_list: [start, ...]` (what the app sends). Every time must be one of the event's
 * slots and appear once: anything else used to be stored as-is and break the .ics download.
 */
async function normalizeLockedSlots(env, eventId, body) {
  let requested;
  if (Array.isArray(body.slots)) {
    requested = [];
    for (const slot of body.slots) {
      if (!slot || typeof slot !== 'object') return { error: 'Each slot needs slot_start_utc and slot_end_utc' };
      requested.push({ start: slot.slot_start_utc, end: slot.slot_end_utc });
    }
  } else if (Array.isArray(body.slot_start_utc_list)) {
    requested = body.slot_start_utc_list.map((start) => ({ start, end: undefined }));
  } else {
    return { error: 'Invalid lock payload' };
  }

  const { results: eventSlots } = await env.DB.prepare(
    'SELECT slot_start_utc, slot_end_utc FROM event_slots WHERE event_id = ?'
  ).bind(eventId).all();
  const slotByStart = new Map((eventSlots || []).map((slot) => [canonicalTime(slot.slot_start_utc), slot]));

  const seen = new Set();
  const normalized = [];
  for (const { start, end } of requested) {
    const key = canonicalTime(start);
    const slot = key && slotByStart.get(key);
    if (!slot) return { error: 'Locked time is not one of this event\'s slots' };
    if (end !== undefined && canonicalTime(end) !== canonicalTime(slot.slot_end_utc))
      return { error: 'Locked time is not one of this event\'s slots' };
    if (seen.has(key)) return { error: 'Each time can be locked only once' };
    seen.add(key);
    normalized.push({ slot_start_utc: slot.slot_start_utc, slot_end_utc: slot.slot_end_utc });
  }
  return { value: normalized };
}
