// PUT /api/events/:slug/participants/:participant_id/availability — Replace all votes
import {
  handleOptions, jsonResponse, errorResponse, uuid,
  getParticipantAuth, verifyParticipantToken,
  parseJSON, checkRateLimits,
} from '../../../../_helpers.js';
import { isValidTimezone } from '../../../../_validate.js';
import { recordUsage } from '../../../../_usage.js';
import { refreshTelegramCard } from '../../../../_telegram.js';

const VALID_VOTE_TYPES = ['available', 'if_needed', 'cannot_make'];
const AVAILABILITY_RATE_LIMIT_WINDOWS = [
  { maxRequests: 15, windowMs: 30_000 },
  { maxRequests: 50, windowMs: 10 * 60_000 },
];
// About 100 voters behind one campus or office address fit easily; one client alone cannot
// write more than about a third of the D1 Free daily budget.
const AVAILABILITY_ROWS_PER_DAY = [{ maxRequests: 30_000, windowMs: 24 * 60 * 60_000 }];
const AVAILABILITY_PARTICIPANT_RATE_LIMIT_WINDOWS = [
  { maxRequests: 15, windowMs: 60_000 },
  { maxRequests: 60, windowMs: 10 * 60_000 },
];

function canonicalizeTimestamp(value) {
  if (typeof value !== 'string' || !value) {
    return value;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

async function buildHeatmap(env, eventId) {
  const { results: eventSlots } = await env.DB.prepare(
    'SELECT slot_start_utc, slot_end_utc FROM event_slots WHERE event_id = ?'
  ).bind(eventId).all();
  const { results: availabilityRows } = await env.DB.prepare(
    'SELECT a.slot_start_utc, a.slot_end_utc, a.vote_type FROM availability a JOIN participants p ON p.id = a.participant_id WHERE p.event_id = ?'
  ).bind(eventId).all();

  const countsBySlot = new Map();
  for (const row of availabilityRows || []) {
    const key = canonicalizeTimestamp(row.slot_start_utc);
    const current = countsBySlot.get(key) || {
      slot_start_utc: canonicalizeTimestamp(row.slot_start_utc),
      slot_end_utc: canonicalizeTimestamp(row.slot_end_utc),
      count: 0,
      available_count: 0,
      if_needed_count: 0,
      cannot_make_count: 0,
    };
    current.count += 1;
    if (row.vote_type === 'if_needed') {
      current.if_needed_count += 1;
    } else if (row.vote_type === 'cannot_make') {
      current.cannot_make_count += 1;
    } else {
      current.available_count += 1;
    }
    countsBySlot.set(key, current);
  }

  return (eventSlots || []).map((slot) => countsBySlot.get(canonicalizeTimestamp(slot.slot_start_utc)) || {
    slot_start_utc: canonicalizeTimestamp(slot.slot_start_utc),
    slot_end_utc: canonicalizeTimestamp(slot.slot_end_utc),
    count: 0,
    available_count: 0,
    if_needed_count: 0,
    cannot_make_count: 0,
  });
}

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'PUT') return errorResponse('Method not allowed', 405, request);

  const { slug, participant_id } = params;
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';

  // Auth: participant must own this
  const partAuth = getParticipantAuth(request, slug);
  if (!partAuth || partAuth.participantId !== participant_id)
    return errorResponse('Unauthorized', 401, request);
  if (!(await verifyParticipantToken(env, slug, partAuth.participantId, partAuth.editToken)))
    return errorResponse('Unauthorized', 401, request);

  // Check event exists and not locked
  const event = await env.DB.prepare('SELECT id, is_locked, allow_if_needed FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);
  if (event.is_locked) return errorResponse('Event is locked', 400, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid request body', 400, request); }

  let votes = body.availability;
  if (!Array.isArray(votes)) {
    const hasLegacyAvailabilityShape =
      Array.isArray(body.slot_start_utc) ||
      Array.isArray(body.if_needed_slot_start_utc) ||
      Array.isArray(body.cannot_make_slot_start_utc);
    const availableStarts = Array.isArray(body.slot_start_utc) ? body.slot_start_utc : [];
    const ifNeededStarts = Array.isArray(body.if_needed_slot_start_utc) ? body.if_needed_slot_start_utc : [];
    const cannotMakeStarts = Array.isArray(body.cannot_make_slot_start_utc) ? body.cannot_make_slot_start_utc : [];
    if (hasLegacyAvailabilityShape) {
      const { results: eventSlots } = await env.DB.prepare(
        'SELECT slot_start_utc, slot_end_utc FROM event_slots WHERE event_id = ?'
      ).bind(event.id).all();
      const slotMap = new Map((eventSlots || []).map((slot) => [canonicalizeTimestamp(slot.slot_start_utc), canonicalizeTimestamp(slot.slot_end_utc)]));
      // Times no longer in the event (removed via PUT /days) are skipped, like below.
      const buildVotes = (slotStarts, voteType) => slotStarts
        .filter((slotStartUTC) => slotMap.has(canonicalizeTimestamp(slotStartUTC)))
        .map((slotStartUTC) => ({
        slot_start_utc: canonicalizeTimestamp(slotStartUTC),
        slot_end_utc: slotMap.get(canonicalizeTimestamp(slotStartUTC)),
        vote_type: voteType,
      }));
      votes = [
        ...buildVotes(availableStarts, 'available'),
        ...buildVotes(ifNeededStarts, 'if_needed'),
        ...buildVotes(cannotMakeStarts, 'cannot_make'),
      ];
    }
  }
  if (!Array.isArray(votes)) return errorResponse('availability must be an array', 400, request);

  // Validate votes
  for (const v of votes) {
    if (!v || typeof v !== 'object') return errorResponse('Each vote must be an object', 400, request);
    if (!v.slot_start_utc || !v.slot_end_utc) return errorResponse('Each vote needs slot_start_utc and slot_end_utc', 400, request);
    if (!VALID_VOTE_TYPES.includes(v.vote_type || 'available'))
      return errorResponse(`Invalid vote_type: ${v.vote_type}`, 400, request);
  }

  // Every vote must be one of this event's slots, once, with an allowed answer.
  const { results: knownSlots } = await env.DB.prepare(
    'SELECT slot_start_utc, slot_end_utc FROM event_slots WHERE event_id = ?'
  ).bind(event.id).all();
  const slotByStart = new Map((knownSlots || []).map((slot) => [canonicalizeTimestamp(slot.slot_start_utc), slot]));
  const knownStarts = new Set(slotByStart.keys());
  const seenStarts = new Set();
  // A time the organizer has since removed (PUT /days) is skipped, not refused: a voter whose
  // page predates the change still saves the rest of their answers.
  votes = votes.filter((v) => knownStarts.has(canonicalizeTimestamp(v.slot_start_utc)));
  for (const v of votes) {
    const start = canonicalizeTimestamp(v.slot_start_utc);
    if (seenStarts.has(start)) return errorResponse('Each time can have only one answer', 400, request);
    seenStarts.add(start);
    if ((v.vote_type || 'available') === 'if_needed' && !event.allow_if_needed) {
      return errorResponse('This event does not use "If needed"', 400, request);
    }
  }

  const normalizedVotes = votes
    .map((vote) => ({
      slot_start_utc: canonicalizeTimestamp(vote.slot_start_utc),
      slot_end_utc: canonicalizeTimestamp(slotByStart.get(canonicalizeTimestamp(vote.slot_start_utc)).slot_end_utc),
      vote_type: vote.vote_type || 'available',
    }))
    .sort((a, b) => {
      if (a.slot_start_utc !== b.slot_start_utc) return a.slot_start_utc.localeCompare(b.slot_start_utc);
      if (a.slot_end_utc !== b.slot_end_utc) return a.slot_end_utc.localeCompare(b.slot_end_utc);
      return a.vote_type.localeCompare(b.vote_type);
    });
  // The participant's own zone, so they see their times in it on the next visit.
  // Optional: an unknown or missing zone keeps the stored one.
  const requestedTimezone = typeof body.timezone === 'string' && isValidTimezone(body.timezone) ? body.timezone : null;

  // A PUT is a full replace. When it matches what is already stored (a retry, or a
  // keepalive flush racing the debounced save), answer without writing and without
  // spending rate-limit budget. Compare with D1, never with earlier requests: an
  // undo (X, X+s, X) or a retry after a 429 must still be written.
  const stored = await env.DB.prepare(
    'SELECT p.timezone, a.slot_start_utc, a.slot_end_utc, a.vote_type FROM participants p LEFT JOIN availability a ON a.participant_id = p.id WHERE p.id = ?'
  ).bind(participant_id).all();
  const storedRows = stored.results || [];
  const storedTimezone = storedRows[0]?.timezone ?? null;
  const storedVotes = storedRows
    .filter((row) => row.slot_start_utc)
    .map((row) => ({
      slot_start_utc: canonicalizeTimestamp(row.slot_start_utc),
      slot_end_utc: canonicalizeTimestamp(row.slot_end_utc),
      vote_type: row.vote_type || 'available',
      stored_start: row.slot_start_utc,
    }));
  const voteKey = (list) => list
    .map((v) => `${v.slot_start_utc}|${v.slot_end_utc}|${v.vote_type}`)
    .sort()
    .join('\n');
  const timezoneChanged = requestedTimezone !== null && requestedTimezone !== storedTimezone;

  // With `base` (the selection this device last saw on the server), apply only what changed
  // from base to this request on top of what is stored now. Two tabs or devices of the same
  // person then merge instead of the later save erasing the other's taps.
  const finalVotes = mergeWithBase(body.base, normalizedVotes, storedVotes, slotByStart);
  const mine = ownSelection(finalVotes);

  if (!timezoneChanged && voteKey(storedVotes) === voteKey(finalVotes)) {
    return jsonResponse({
      ok: true,
      count: finalVotes.length,
      updated_slots: finalVotes.length,
      deduped: true,
      ...mine,
      heatmap: await buildHeatmap(env, event.id),
    }, 200, request);
  }

  if (!(await checkRateLimits(env, `availability-ip:${slug}:${ip}`, AVAILABILITY_RATE_LIMIT_WINDOWS))) {
    return errorResponse('Rate limit exceeded', 429, request);
  }
  if (!(await checkRateLimits(env, `availability-participant:${slug}:${participant_id}`, AVAILABILITY_PARTICIPANT_RATE_LIMIT_WINDOWS))) {
    return errorResponse('Rate limit exceeded', 429, request);
  }

  // Write only what changed: re-sending a whole selection to flip one slot must not
  // rewrite every row (D1 Free allows 100,000 row writes a day for the whole site).
  const storedByStart = new Map(storedVotes.map((v) => [v.slot_start_utc, v]));
  const finalByStart = new Map(finalVotes.map((v) => [v.slot_start_utc, v]));
  const statements = [];
  for (const [start, old] of storedByStart) {
    const next = finalByStart.get(start);
    if (!next) {
      statements.push(env.DB.prepare('DELETE FROM availability WHERE participant_id = ? AND slot_start_utc = ?')
        .bind(participant_id, old.stored_start));
    } else if (next.vote_type !== old.vote_type) {
      statements.push(env.DB.prepare('UPDATE availability SET vote_type = ? WHERE participant_id = ? AND slot_start_utc = ?')
        .bind(next.vote_type, participant_id, old.stored_start));
    }
  }
  // Stored exactly as the event's own slot: a client-sent end time is never trusted.
  for (const [start, v] of finalByStart) {
    if (storedByStart.has(start)) continue;
    const slot = slotByStart.get(start);
    statements.push(
      env.DB.prepare(`
        INSERT INTO availability (id, participant_id, slot_start_utc, slot_end_utc, vote_type)
        VALUES (?, ?, ?, ?, ?)
      `).bind(uuid(), participant_id, slot.slot_start_utc, slot.slot_end_utc, v.vote_type)
    );
  }
  // A daily budget of rows written per address, so one client cannot spend the site's quota.
  if (statements.length > 0
    && !(await checkRateLimits(env, `availability-rows:${ip}`, AVAILABILITY_ROWS_PER_DAY, { cost: statements.length }))) {
    return errorResponse('Rate limit exceeded', 429, request);
  }
  if (timezoneChanged) {
    statements.push(
      env.DB.prepare('UPDATE participants SET timezone = ? WHERE id = ?').bind(requestedTimezone, participant_id)
    );
  }

  // D1 batch is transactional
  await env.DB.batch(statements);
  recordUsage(context, { counts: { votes_saved: 1 }, eventId: event.id, voterId: participant_id });
  refreshTelegramCard(context, event.id);

  return jsonResponse({
    ok: true,
    count: finalVotes.length,
    updated_slots: finalVotes.length,
    ...mine,
    heatmap: await buildHeatmap(env, event.id),
  }, 200, request);
}

function voteTypesByStart(votes) {
  return new Map(votes.map((v) => [v.slot_start_utc, v.vote_type]));
}

function baseTypesByStart(base) {
  const types = new Map();
  const add = (list, type) => {
    if (!Array.isArray(list)) return;
    for (const start of list) {
      if (typeof start === 'string') types.set(canonicalizeTimestamp(start), type);
    }
  };
  add(base.slot_start_utc, 'available');
  add(base.if_needed_slot_start_utc, 'if_needed');
  add(base.cannot_make_slot_start_utc, 'cannot_make');
  return types;
}

/** Without a base the request is the whole new selection; with one, only its changes apply. */
function mergeWithBase(base, requested, stored, slotByStart) {
  if (!base || typeof base !== 'object' || Array.isArray(base)) return requested;
  const before = baseTypesByStart(base);
  const after = voteTypesByStart(requested);
  const merged = voteTypesByStart(stored);
  for (const start of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(start) === after.get(start)) continue;
    if (after.has(start)) merged.set(start, after.get(start));
    else merged.delete(start);
  }
  return [...merged]
    .filter(([start]) => slotByStart.has(start))
    .map(([start, voteType]) => ({
      slot_start_utc: start,
      slot_end_utc: canonicalizeTimestamp(slotByStart.get(start).slot_end_utc),
      vote_type: voteType,
    }))
    .sort((a, b) => a.slot_start_utc.localeCompare(b.slot_start_utc));
}

function ownSelection(votes) {
  const of = (type) => votes.filter((v) => v.vote_type === type).map((v) => v.slot_start_utc);
  return {
    my_availability: of('available'),
    my_if_needed_availability: of('if_needed'),
    my_cannot_make_availability: of('cannot_make'),
  };
}
