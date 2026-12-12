// GET/PATCH/DELETE /api/events/:slug
import {
  handleOptions, jsonResponse, errorResponse, uuid,
  getOrganizerToken, verifyOrganizerToken, getParticipantAuth,
  verifyParticipantToken, parseJSON, corsHeaders,
} from '../_helpers.js';
import { isPastRetention, schedulePurge, touchEvent } from '../_retention.js';
import { recordUsage } from '../_usage.js';
import { eventChanged } from '../_platforms.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);

  const slug = params.slug;
  if (!slug) return errorResponse('Missing slug', 400, request);

  if (request.method === 'GET') {
    schedulePurge(context, 0.05);
    return getEvent(context, slug);
  }
  if (request.method === 'PATCH') return updateEvent(context, slug);
  if (request.method === 'DELETE') return deleteEvent(env, request, slug);
  return errorResponse('Method not allowed', 405, request);
}

// ============================================================
// GET /api/events/:slug — Full event with participants, heatmap
// ============================================================
async function getEvent(context, slug) {
  const { env, request } = context;
  const event = await env.DB.prepare('SELECT * FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);

  // Past retention: delete now (cascades to votes and voters) and answer as if it never existed.
  if (isPastRetention(event)) {
    await env.DB.prepare('DELETE FROM events WHERE id = ?').bind(event.id).run();
    return errorResponse('Event not found', 404, request);
  }

  // Record the visit (at most one write an hour); for recurring events this moves the deletion date.
  const deletionAt = await touchEvent(env, event);
  recordUsage(context, { eventId: event.id, title: event.title });

  // Check organizer auth
  const orgToken = getOrganizerToken(request, slug);
  const isOrganizer = orgToken ? await verifyOrganizerToken(env, slug, orgToken) : false;

  // Check participant auth
  const partAuth = getParticipantAuth(request, slug);
  let currentParticipantId = null;
  if (partAuth) {
    const valid = await verifyParticipantToken(env, slug, partAuth.participantId, partAuth.editToken);
    if (valid) currentParticipantId = partAuth.participantId;
  }

  // Load slots
  const { results: slots } = await env.DB.prepare(
    'SELECT * FROM event_slots WHERE event_id = ? ORDER BY day_sort, time_sort'
  ).bind(event.id).all();

  // Load participants
  const { results: participants } = await env.DB.prepare(
    'SELECT id, event_id, name, timezone, contact_value, organizer_note, created_at FROM participants WHERE event_id = ? ORDER BY created_at'
  ).bind(event.id).all();

  // All votes in one query: D1 allows 50 queries per request on the Free plan, so a query per
  // voter broke events with ~40+ voters.
  const { results: allAvailability } = participants.length === 0 ? { results: [] } : await env.DB.prepare(
    'SELECT a.* FROM availability a JOIN participants p ON p.id = a.participant_id WHERE p.event_id = ?'
  ).bind(event.id).all();

  // Build per-participant availability map
  const votesByParticipant = new Map();
  for (const a of allAvailability) {
    const list = votesByParticipant.get(a.participant_id) || [];
    list.push({ slot_start_utc: a.slot_start_utc, slot_end_utc: a.slot_end_utc, vote_type: a.vote_type });
    votesByParticipant.set(a.participant_id, list);
  }
  const participantsWithVotes = participants.map(p => ({
    ...p,
    // Only show contact_value and organizer_note to organizer
    contact_value: isOrganizer ? p.contact_value : undefined,
    organizer_note: isOrganizer ? p.organizer_note : undefined,
    availability: votesByParticipant.get(p.id) || [],
  }));

  // Build heatmap
  const heatmap = buildHeatmap(slots, allAvailability, event.allow_if_needed);

  // Load locked slots
  const { results: lockedSlots } = await env.DB.prepare(
    'SELECT * FROM event_locked_slots WHERE event_id = ?'
  ).bind(event.id).all();

  // The current voter's own selections, split by vote type (the client restores the
  // grid from these after a reload).
  const mine = currentParticipantId
    ? allAvailability.filter(a => a.participant_id === currentParticipantId)
    : [];
  const mySlots = (type) => mine.filter(a => (a.vote_type || 'available') === type).map(a => a.slot_start_utc);

  // Build response (strip sensitive fields)
  const response = {
    ...eventRecord(event, lockedSlots, deletionAt),

    is_organizer: isOrganizer,
    current_participant_id: currentParticipantId,
    my_availability: mySlots('available'),
    my_if_needed_availability: mySlots('if_needed'),
    my_cannot_make_availability: mySlots('cannot_make'),
    slots,
    participants: participantsWithVotes,
    heatmap,
    locked_slots: lockedSlots,
    // Names per slot for the organizer's "Slot voters" panel (EventPage.tsx).
    ...(isOrganizer ? { slot_votes: buildSlotVotes(participants, allAvailability, !!event.anonymous_mode) } : {}),
  };

  return jsonResponse(response, 200, request);
}

// ============================================================
// PATCH /api/events/:slug — Update event (organizer only)
// ============================================================
async function updateEvent(context, slug) {
  const { env, request } = context;
  const orgToken = getOrganizerToken(request, slug);
  if (!(await verifyOrganizerToken(env, slug, orgToken)))
    return errorResponse('Unauthorized', 401, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid request body', 400, request); }

  const updates = [];
  const values = [];
  let durationReset = null;

  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 200)
      return errorResponse('Invalid title', 400, request);
    updates.push('title = ?');
    values.push(body.title.trim());
  }
  if (body.background_image_data_url !== undefined) {
    const image = body.background_image_data_url;
    if (image !== '' && (typeof image !== 'string' || !/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(image)))
      return errorResponse('Background image must be a PNG, JPEG, WebP or GIF data URL', 400, request);
    if (image.length > 450 * 1024) return errorResponse('Image too large', 400, request);
    updates.push('background_image_data_url = ?');
    values.push(body.background_image_data_url);
  }

  if (body.slot_duration_minutes !== undefined) {
    const duration = body.slot_duration_minutes;
    if (!Number.isInteger(duration) || duration < 15 || duration > 1440 || duration % 15 !== 0)
      return errorResponse('Invalid slot duration', 400, request);
    const event = await env.DB.prepare('SELECT id, is_locked, slot_duration_minutes FROM events WHERE slug = ?').bind(slug).first();
    if (!event) return errorResponse('Event not found', 404, request);
    if (event.is_locked) return errorResponse('Unlock the event before changing its duration', 409, request);
    if (duration !== event.slot_duration_minutes) {
      const votes = await env.DB.prepare('SELECT COUNT(*) AS count FROM availability a JOIN participants p ON p.id = a.participant_id WHERE p.event_id = ?').bind(event.id).first();
      if (votes?.count > 0 && body.clear_existing_votes !== true)
        return errorResponse('Changing duration requires confirmation to clear existing votes', 409, request);
      durationReset = { eventId: event.id, duration, clearVotes: (votes?.count ?? 0) > 0 };
    }
  }

  if (updates.length === 0 && !durationReset) return errorResponse('No updates provided', 400, request);

  if (durationReset) {
    const statements = [];
    if (durationReset.clearVotes) {
      statements.push(env.DB.prepare('DELETE FROM availability WHERE participant_id IN (SELECT id FROM participants WHERE event_id = ?)').bind(durationReset.eventId));
    }
    statements.push(env.DB.prepare("UPDATE event_slots SET slot_end_utc = strftime('%Y-%m-%dT%H:%M:%fZ', slot_start_utc, ?), time_label = time_key || ' – ' || printf('%02d:%02d', ((CAST(substr(time_key, 1, 2) AS INTEGER) * 60 + CAST(substr(time_key, 4, 2) AS INTEGER) + ?) / 60) % 24, (CAST(substr(time_key, 1, 2) AS INTEGER) * 60 + CAST(substr(time_key, 4, 2) AS INTEGER) + ?) % 60) WHERE event_id = ?")
      .bind(`+${durationReset.duration} minutes`, durationReset.duration, durationReset.duration, durationReset.eventId));
    updates.push('slot_duration_minutes = ?');
    values.push(durationReset.duration);
    statements.push(env.DB.prepare(`UPDATE events SET ${updates.join(', ')} WHERE slug = ?`).bind(...values, slug));
    await env.DB.batch(statements);
    const updatedEvent = await env.DB.prepare('SELECT * FROM events WHERE slug = ?').bind(slug).first();
    if (!updatedEvent) return errorResponse('Event not found', 404, request);
    eventChanged(context, updatedEvent.id, { force: true });
    const { results: lockedSlots } = await env.DB.prepare('SELECT * FROM event_locked_slots WHERE event_id = ?').bind(updatedEvent.id).all();
    return jsonResponse({ event: eventRecord(updatedEvent, lockedSlots, updatedEvent.expires_at), votes_cleared: durationReset.clearVotes }, 200, request);
  }

  values.push(slug);
  await env.DB.prepare(`UPDATE events SET ${updates.join(', ')} WHERE slug = ?`).bind(...values).run();
  // The client replaces its event record with this one (UpdateEventResponse in frontend/src/types/api.ts).
  const event = await env.DB.prepare('SELECT * FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);
  // A new name shows on the group card right away.
  if (body.title !== undefined) eventChanged(context, event.id, { force: true });
  const { results: lockedSlots } = await env.DB.prepare(
    'SELECT * FROM event_locked_slots WHERE event_id = ?'
  ).bind(event.id).all();
  return jsonResponse({ event: eventRecord(event, lockedSlots, event.expires_at) }, 200, request);
}

// ============================================================
// DELETE /api/events/:slug — Delete event (organizer only)
// ============================================================
async function deleteEvent(env, request, slug) {
  const orgToken = getOrganizerToken(request, slug);
  if (!(await verifyOrganizerToken(env, slug, orgToken)))
    return errorResponse('Unauthorized', 401, request);

  // CASCADE deletes participants, availability, slots, locked_slots
  await env.DB.prepare('DELETE FROM events WHERE slug = ?').bind(slug).run();
  return jsonResponse({ ok: true }, 200, request);
}

// ============================================================
// Helpers
// ============================================================

// The public event fields (EventRecord in frontend/src/types/api.ts). GET spreads them into its
// flat response; PATCH returns them as `event`.
function eventRecord(event, lockedSlots, expiresAt) {
  return {
    id: event.id,
    slug: event.slug,
    title: event.title,
    background_image_data_url: event.background_image_data_url || undefined,
    event_type: event.event_type,
    event_timezone: event.event_timezone,
    slot_duration_minutes: event.slot_duration_minutes,
    allow_if_needed: !!event.allow_if_needed,
    anonymous_mode: !!event.anonymous_mode,
    require_contact: !!event.require_contact,
    contact_label: event.contact_label,
    require_comment: !!event.require_comment,
    comment_label: event.comment_label,
    any_time: !!event.any_time,
    one_time_dates: safeParseJSON(event.one_time_dates, []),
    recurring_weekdays: safeParseJSON(event.recurring_weekdays, []),
    access_passcode_required: !!event.access_passcode_hash,
    start_date: event.start_date,
    end_date: event.end_date,
    daily_start_time: event.daily_start_time,
    daily_end_time: event.daily_end_time,
    is_locked: !!event.is_locked,
    locked_slot_start_utc: event.locked_slot_start_utc,
    locked_slot_end_utc: event.locked_slot_end_utc,
    locked_slot_start_utc_list: lockedSlots.map(s => s.slot_start_utc),
    created_at: event.created_at,
    expires_at: expiresAt,
  };
}

// { slot_start_utc: [{ participant_id, name, anonymous }] } for "available" and "if needed" votes.
function buildSlotVotes(participants, allAvailability, anonymousMode) {
  const byId = new Map(participants.map(p => [p.id, p]));
  const slotVotes = {};
  for (const a of allAvailability) {
    if (a.vote_type === 'cannot_make') continue;
    const p = byId.get(a.participant_id);
    if (!p) continue;
    (slotVotes[a.slot_start_utc] ||= []).push({ participant_id: p.id, name: p.name, anonymous: anonymousMode });
  }
  return slotVotes;
}

function buildHeatmap(slots, allAvailability, allowIfNeeded) {
  // One pass over the votes, not one per slot.
  const tally = new Map();
  for (const a of allAvailability) {
    const t = tally.get(a.slot_start_utc) || { available: 0, if_needed: 0, cannot_make: 0 };
    if (a.vote_type in t) t[a.vote_type] += 1;
    tally.set(a.slot_start_utc, t);
  }
  return slots.map(slot => {
    const { available, if_needed: ifNeeded, cannot_make: cannotMake } =
      tally.get(slot.slot_start_utc) || { available: 0, if_needed: 0, cannot_make: 0 };
    return {
      slot_start_utc: slot.slot_start_utc,
      slot_end_utc: slot.slot_end_utc,
      count: available + (allowIfNeeded ? ifNeeded : 0),
      available_count: available,
      if_needed_count: ifNeeded,
      cannot_make_count: cannotMake,
    };
  });
}

function safeParseJSON(str, fallback) {
  try { return JSON.parse(str); }
  catch { return fallback; }
}
