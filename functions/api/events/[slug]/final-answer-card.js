// GET /api/events/:slug/final-answer-card — Get finalized event summary
import { handleOptions, jsonResponse, errorResponse } from '../../_helpers.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'GET') return errorResponse('Method not allowed', 405, request);

  const slug = params.slug;
  const event = await env.DB.prepare(
    'SELECT id, title, event_timezone, is_locked FROM events WHERE slug = ?'
  ).bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);
  if (!event.is_locked) return errorResponse('Event is not finalized', 400, request);

  const { results: lockedSlots } = await env.DB.prepare(
    'SELECT slot_start_utc, slot_end_utc FROM event_locked_slots WHERE event_id = ? ORDER BY slot_start_utc'
  ).bind(event.id).all();

  const { results: participants } = await env.DB.prepare(
    'SELECT name FROM participants WHERE event_id = ? ORDER BY created_at'
  ).bind(event.id).all();

  return jsonResponse({
    title: event.title,
    timezone: event.event_timezone,
    locked_slots: lockedSlots,
    participants: participants.map(p => p.name),
    url: `${env.APP_ORIGIN || 'https://whenwemeet.io'}/e/${slug}`,
  }, 200, request);
}
