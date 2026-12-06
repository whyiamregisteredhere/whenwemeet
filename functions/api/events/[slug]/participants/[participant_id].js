// PATCH /api/events/:slug/participants/:participant_id — Update participant name
import {
  handleOptions, jsonResponse, errorResponse,
  getParticipantAuth, verifyParticipantToken, getOrganizerToken, verifyOrganizerToken,
  parseJSON, optionalText,
} from '../../../_helpers.js';
import { eventChanged } from '../../../_platforms.js';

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
    if (!(await verifyParticipantToken(env, slug, partAuth.participantId, partAuth.editToken)))
      return errorResponse('Unauthorized', 401, request);
  }

  // The organizer token proves ownership of this slug's event only, so the participant
  // must belong to that event (participant ids are public in GET /api/events/:slug).
  const participant = await env.DB.prepare(
    'SELECT p.id, p.event_id FROM participants p JOIN events e ON e.id = p.event_id WHERE p.id = ? AND e.slug = ?'
  ).bind(participant_id, slug).first();
  if (!participant) return errorResponse('Participant not found', 404, request);

  let body;
  try { body = await parseJSON(request); }
  catch { return errorResponse('Invalid request body', 400, request); }

  const updates = [];
  const values = [];

  if (body.name !== undefined) {
    if (typeof body.name !== 'string') return errorResponse('Name must be text', 400, request);
    const name = body.name.trim();
    if (!name || name.length > 100) return errorResponse('Name is required (max 100 chars)', 400, request);
    updates.push('name = ?');
    values.push(name);
  }

  // Organizer can update organizer_note
  if (isOrganizer) {
    if (body.organizer_note !== undefined) {
      const note = optionalText(body, 'organizer_note', 500, 'Note');
      if (note.error) return errorResponse(note.error, 400, request);
      updates.push('organizer_note = ?');
      values.push(note.value);
    }
  }

  // notification_email / notify_on_finalize are no longer accepted: nothing sends email,
  // so storing an address would imply a notification that never comes.

  if (updates.length === 0) return errorResponse('No updates', 400, request);

  values.push(participant.id, participant.event_id);
  await env.DB.prepare(
    `UPDATE participants SET ${updates.join(', ')} WHERE id = ? AND event_id = ?`
  ).bind(...values).run();

  // The client merges this into its participant list (UpdateParticipantResponse).
  const updated = await env.DB.prepare(
    'SELECT id, event_id, name, timezone, organizer_note, created_at FROM participants WHERE id = ? AND event_id = ?'
  ).bind(participant.id, participant.event_id).first();
  if (!updated) return errorResponse('Participant not found', 404, request);
  // The group card lists voters by name.
  if (body.name !== undefined) eventChanged(context, participant.event_id);
  if (!isOrganizer) delete updated.organizer_note;
  return jsonResponse({ participant: updated }, 200, request);
}
