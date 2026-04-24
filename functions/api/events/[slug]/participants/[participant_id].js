// PATCH /api/events/:slug/participants/:participant_id — Update participant name
import {
  handleOptions, jsonResponse, errorResponse,
  getParticipantAuth, verifyParticipantToken, getOrganizerToken, verifyOrganizerToken,
  parseJSON, now,
} from '../../../_helpers.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'PATCH') return errorResponse('Method not allowed', 405, request);

  const { slug, participant_id } = params;

  // Auth: either organizer or the participant themselves
  const orgToken = getOrganizerToken(request, slug);
  const isOrganizer = orgToken ? await verifyOrganizerToken(env, slug, orgToken) : false;

  if (!isOrganizer) {
    const partAuth = getParticipantAuth(request, slug);
    if (!partAuth || partAuth.participantId !== participant_id)
      return errorResponse('Unauthorized', 401, request);
    if (!(await verifyParticipantToken(env, partAuth.participantId, partAuth.editToken)))
      return errorResponse('Unauthorized', 401, request);
  }

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid request body', 400, request); }

  const updates = [];
  const values = [];

  if (body.name !== undefined) {
    const name = (body.name || '').trim();
    if (!name || name.length > 100) return errorResponse('Invalid name', 400, request);
    updates.push('name = ?');
    values.push(name);
  }

  // Organizer can update contact_value and organizer_note
  if (isOrganizer) {
    if (body.organizer_note !== undefined) {
      updates.push('organizer_note = ?');
      values.push(body.organizer_note || '');
    }
  }

  if (body.notification_email !== undefined) {
    updates.push('notification_email = ?');
    values.push(body.notification_email || '');
  }
  if (body.notify_on_finalize !== undefined) {
    updates.push('notify_on_finalize = ?');
    values.push(body.notify_on_finalize ? 1 : 0);
  }

  if (updates.length === 0) return errorResponse('No updates', 400, request);

  values.push(participant_id);
  await env.DB.prepare(
    `UPDATE participants SET ${updates.join(', ')} WHERE id = ?`
  ).bind(...values).run();

  return jsonResponse({ ok: true }, 200, request);
}
