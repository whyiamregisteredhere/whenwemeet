// GET /api/events/:slug/view — Compact event view
import {
  handleOptions, jsonResponse, errorResponse,
  getOrganizerToken, verifyOrganizerToken, now,
} from '../../_helpers.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'GET') return errorResponse('Method not allowed', 405, request);

  const slug = params.slug;
  const event = await env.DB.prepare(
    'SELECT id, slug, title, event_type, event_timezone, is_locked, created_at, expires_at FROM events WHERE slug = ?'
  ).bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);

  // Touch last_accessed_at
  await env.DB.prepare('UPDATE events SET last_accessed_at = ? WHERE id = ?').bind(now(), event.id).run();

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
