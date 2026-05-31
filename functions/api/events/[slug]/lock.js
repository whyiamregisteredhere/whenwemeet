// POST/PUT /api/events/:slug/lock — Finalize event (lock in a time)
import {
  handleOptions, jsonResponse, errorResponse, uuid,
  getOrganizerToken, verifyOrganizerToken, parseJSON, now,
} from '../../_helpers.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);

  const slug = params.slug;
  const orgToken = getOrganizerToken(request, slug);
  if (!(await verifyOrganizerToken(env, slug, orgToken)))
    return errorResponse('Unauthorized', 401, request);

  if (request.method === 'POST') return lockEvent(env, request, slug);
  if (request.method === 'PUT') return updateLockedSlots(env, request, slug);
  return errorResponse('Method not allowed', 405, request);
}

async function lockEvent(env, request, slug) {
  const event = await env.DB.prepare('SELECT * FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid request body', 400, request); }

  const slotsToLock = await normalizeLockedSlots(env, event.id, body);
  if (!slotsToLock) {
    return errorResponse('Invalid lock payload', 400, request);
  }

  for (const s of slotsToLock) {
    if (!s.slot_start_utc || !s.slot_end_utc)
      return errorResponse('Each slot needs slot_start_utc and slot_end_utc', 400, request);
  }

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

  return jsonResponse({
    ok: true,
    is_locked: true,
    locked_slots: slotsToLock,
  }, 200, request);
}

async function updateLockedSlots(env, request, slug) {
  const event = await env.DB.prepare('SELECT * FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);
  if (!event.is_locked) return errorResponse('Event is not locked', 400, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid request body', 400, request); }

  const slotsToLock = await normalizeLockedSlots(env, event.id, body);
  if (!slotsToLock) {
    return errorResponse('Invalid lock payload', 400, request);
  }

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

  return jsonResponse({ ok: true, locked_slots: slotsToLock }, 200, request);
}

async function normalizeLockedSlots(env, eventId, body) {
  if (Array.isArray(body?.slots)) {
    return body.slots;
  }
  if (Array.isArray(body?.slot_start_utc_list)) {
    const eventSlots = await env.DB.prepare(
      'SELECT slot_start_utc, slot_end_utc FROM event_slots WHERE event_id = ?'
    ).bind(eventId).all();
    const slotMap = new Map((eventSlots.results || []).map((slot) => [slot.slot_start_utc, slot]));
    const normalized = body.slot_start_utc_list.map((start) => slotMap.get(start)).filter(Boolean);
    if (body.slot_start_utc_list.length > 0 && normalized.length !== body.slot_start_utc_list.length) {
      return null;
    }
    return normalized;
  }
  return null;
}
