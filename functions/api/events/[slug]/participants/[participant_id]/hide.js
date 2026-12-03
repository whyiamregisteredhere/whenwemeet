// POST /api/events/:slug/participants/:participant_id/hide — Hide event from participant view
import {
  handleOptions, jsonResponse, errorResponse,
  getParticipantAuth, verifyParticipantToken, now,
} from '../../../../_helpers.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'POST') return errorResponse('Method not allowed', 405, request);

  const { slug, participant_id } = params;

  // Auth
  const partAuth = getParticipantAuth(request, slug);
  if (!partAuth || partAuth.participantId !== participant_id)
    return errorResponse('Unauthorized', 401, request);
  if (!(await verifyParticipantToken(env, slug, partAuth.participantId, partAuth.editToken)))
    return errorResponse('Unauthorized', 401, request);

  const event = await env.DB.prepare('SELECT id FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);

  await env.DB.prepare(`
    INSERT OR IGNORE INTO participant_event_hides (participant_id, event_id, hidden_at)
    VALUES (?, ?, ?)
  `).bind(participant_id, event.id, now()).run();

  return jsonResponse({ ok: true }, 200, request);
}
