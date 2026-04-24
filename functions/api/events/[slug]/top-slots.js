// GET /api/events/:slug/top-slots — Best time slots ranked by availability
import { handleOptions, jsonResponse, errorResponse } from '../../_helpers.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'GET') return errorResponse('Method not allowed', 405, request);

  const slug = params.slug;
  const event = await env.DB.prepare('SELECT id, allow_if_needed FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);

  // Count participants
  const { results: participants } = await env.DB.prepare(
    'SELECT id FROM participants WHERE event_id = ?'
  ).bind(event.id).all();
  const totalParticipants = participants.length;

  if (totalParticipants === 0) return jsonResponse({ slots: [], total_participants: 0 }, 200, request);

  // Load slots + compute heatmap inline
  const { results: slots } = await env.DB.prepare(
    'SELECT slot_start_utc, slot_end_utc FROM event_slots WHERE event_id = ? ORDER BY day_sort, time_sort'
  ).bind(event.id).all();

  const pids = participants.map(p => p.id);
  let allAvail = [];
  for (const pid of pids) {
    const { results } = await env.DB.prepare('SELECT * FROM availability WHERE participant_id = ?').bind(pid).all();
    allAvail.push(...results);
  }

  // Score each slot
  const scored = slots.map(slot => {
    const votes = allAvail.filter(a => a.slot_start_utc === slot.slot_start_utc);
    const available = votes.filter(v => v.vote_type === 'available').length;
    const ifNeeded = votes.filter(v => v.vote_type === 'if_needed').length;
    const score = available + (event.allow_if_needed ? ifNeeded * 0.5 : 0);
    return {
      slot_start_utc: slot.slot_start_utc,
      slot_end_utc: slot.slot_end_utc,
      available_count: available,
      if_needed_count: ifNeeded,
      score,
      pct: Math.round((score / totalParticipants) * 100),
    };
  });

  // Sort by score desc, take top 10
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, 10);

  return jsonResponse({ slots: top, total_participants: totalParticipants }, 200, request);
}
