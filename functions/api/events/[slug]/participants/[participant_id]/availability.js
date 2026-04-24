// PUT /api/events/:slug/participants/:participant_id/availability — Replace all votes
import {
  handleOptions, jsonResponse, errorResponse, uuid,
  getParticipantAuth, verifyParticipantToken,
  parseJSON,
} from '../../../../_helpers.js';

const VALID_VOTE_TYPES = ['available', 'if_needed', 'cannot_make'];

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'PUT') return errorResponse('Method not allowed', 405, request);

  const { slug, participant_id } = params;

  // Auth: participant must own this
  const partAuth = getParticipantAuth(request, slug);
  if (!partAuth || partAuth.participantId !== participant_id)
    return errorResponse('Unauthorized', 401, request);
  if (!(await verifyParticipantToken(env, partAuth.participantId, partAuth.editToken)))
    return errorResponse('Unauthorized', 401, request);

  // Check event exists and not locked
  const event = await env.DB.prepare('SELECT id, is_locked FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);
  if (event.is_locked) return errorResponse('Event is locked', 400, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid request body', 400, request); }

  const votes = body.availability;
  if (!Array.isArray(votes)) return errorResponse('availability must be an array', 400, request);

  // Validate votes
  for (const v of votes) {
    if (!v.slot_start_utc || !v.slot_end_utc) return errorResponse('Each vote needs slot_start_utc and slot_end_utc', 400, request);
    if (!VALID_VOTE_TYPES.includes(v.vote_type || 'available'))
      return errorResponse(`Invalid vote_type: ${v.vote_type}`, 400, request);
  }

  // Replace: delete all existing, insert new (transactional via batch)
  const statements = [
    env.DB.prepare('DELETE FROM availability WHERE participant_id = ?').bind(participant_id),
  ];

  for (const v of votes) {
    statements.push(
      env.DB.prepare(`
        INSERT INTO availability (id, participant_id, slot_start_utc, slot_end_utc, vote_type)
        VALUES (?, ?, ?, ?, ?)
      `).bind(uuid(), participant_id, v.slot_start_utc, v.slot_end_utc, v.vote_type || 'available')
    );
  }

  // D1 batch is transactional
  await env.DB.batch(statements);

  return jsonResponse({ ok: true, count: votes.length }, 200, request);
}
