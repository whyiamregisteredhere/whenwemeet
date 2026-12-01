// GET /api/events/:slug/view — Compact event view
import {
  handleOptions, jsonResponse, errorResponse,
  getOrganizerToken, verifyOrganizerToken,
} from '../../_helpers.js';
import { isPastRetention, touchEvent } from '../../_retention.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'GET') return errorResponse('Method not allowed', 405, request);

  const slug = params.slug;
  const event = await env.DB.prepare(
    'SELECT id, slug, title, event_type, event_timezone, is_locked, created_at, expires_at, end_date, last_accessed_at FROM events WHERE slug = ?'
  ).bind(slug).first();
  if (!event || isPastRetention(event)) return errorResponse('Event not found', 404, request);

  // Record the visit the same way as the full view, so expires_at stays in step for the purge.
  event.expires_at = await touchEvent(env, event);
  delete event.end_date;
  delete event.last_accessed_at;

  const { results: participants } = await env.DB.prepare(
    'SELECT id, name FROM participants WHERE event_id = ?'
  ).bind(event.id).all();

  const orgToken = getOrganizerToken(request, slug);
  const isOrganizer = orgToken ? await verifyOrganizerToken(env, slug, orgToken) : false;

  return jsonResponse({
    ...event,
    is_locked: !!event.is_locked,
    participant_count: participants.length,
    is_organizer: isOrganizer,
  }, 200, request);
}
