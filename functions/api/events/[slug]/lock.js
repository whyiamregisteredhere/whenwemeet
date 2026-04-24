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

  const slotsToLock = body.slots;
  if (!Array.isArray(slotsToLock) || slotsToLock.length === 0)
    return errorResponse('Must provide at least one slot to lock', 400, request);

  // Validate all slots exist
  for (const s of slotsToLock) {
    if (!s.slot_start_utc || !s.slot_end_utc)
      return errorResponse('Each slot needs slot_start_utc and slot_end_utc', 400, request);
  }

  const firstSlot = slotsToLock[0];

  const statements = [
    // Set event as locked
    env.DB.prepare(`
      UPDATE events SET is_locked = 1, locked_slot_start_utc = ?, locked_slot_end_utc = ? WHERE slug = ?
    `).bind(firstSlot.slot_start_utc, firstSlot.slot_end_utc, slug),
    // Clear any existing locked slots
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

  const slotsToLock = body.slots;
  if (!Array.isArray(slotsToLock) || slotsToLock.length === 0)
    return errorResponse('Must provide at least one slot', 400, request);

  const firstSlot = slotsToLock[0];

  const statements = [
    env.DB.prepare(`
      UPDATE events SET locked_slot_start_utc = ?, locked_slot_end_utc = ? WHERE slug = ?
    `).bind(firstSlot.slot_start_utc, firstSlot.slot_end_utc, slug),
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
