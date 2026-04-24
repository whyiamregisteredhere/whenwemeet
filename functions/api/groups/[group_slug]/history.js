// GET /api/groups/:group_slug/history — Group event history
import { handleOptions, jsonResponse, errorResponse } from '../../_helpers.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'GET') return errorResponse('Method not allowed', 405, request);

  const groupSlug = params.group_slug;
  const group = await env.DB.prepare('SELECT id FROM groups WHERE slug = ?').bind(groupSlug).first();
  if (!group) return errorResponse('Group not found', 404, request);

  const { results } = await env.DB.prepare(`
    SELECT e.slug, e.title, e.is_locked, e.created_at,
           e.locked_slot_start_utc, e.locked_slot_end_utc,
           (SELECT COUNT(*) FROM participants p WHERE p.event_id = e.id) as participant_count
    FROM group_events ge
    JOIN events e ON ge.event_id = e.id
    WHERE ge.group_id = ?
    ORDER BY e.created_at DESC
    LIMIT 50
  `).bind(group.id).all();

  return jsonResponse({
    events: results.map(e => ({ ...e, is_locked: !!e.is_locked })),
  }, 200, request);
}
