// GET /api/groups/:group_slug — Get group details
import { handleOptions, jsonResponse, errorResponse } from '../_helpers.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'GET') return errorResponse('Method not allowed', 405, request);

  const groupSlug = params.group_slug;
  const group = await env.DB.prepare('SELECT * FROM groups WHERE slug = ?').bind(groupSlug).first();
  if (!group) return errorResponse('Group not found', 404, request);

  // Load group events
  const { results: groupEvents } = await env.DB.prepare(`
    SELECT e.slug, e.title, e.event_type, e.is_locked, e.created_at, e.expires_at,
           (SELECT COUNT(*) FROM participants p WHERE p.event_id = e.id) as participant_count
    FROM group_events ge
    JOIN events e ON ge.event_id = e.id
    WHERE ge.group_id = ?
    ORDER BY ge.added_at DESC
  `).bind(group.id).all();

  return jsonResponse({
    id: group.id,
    slug: group.slug,
    name: group.name,
    created_at: group.created_at,
    events: groupEvents.map(e => ({
      ...e,
      is_locked: !!e.is_locked,
    })),
  }, 200, request);
}
