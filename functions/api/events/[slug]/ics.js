// GET /api/events/:slug/ics — Download ICS calendar file
import { handleOptions, errorResponse, corsHeaders } from '../../_helpers.js';
import { buildICS } from '../../_utils.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'GET') return errorResponse('Method not allowed', 405, request);

  const slug = params.slug;
  const event = await env.DB.prepare('SELECT id, title, is_locked, event_type, event_timezone FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);
  if (!event.is_locked) return errorResponse('Event is not finalized yet', 400, request);

  const { results: lockedSlots } = await env.DB.prepare(
    'SELECT slot_start_utc, slot_end_utc FROM event_locked_slots WHERE event_id = ?'
  ).bind(event.id).all();

  if (lockedSlots.length === 0) return errorResponse('No locked slots found', 404, request);

  const ics = buildICS(event.title, slug, lockedSlots, new Date(), {
    weeklyIn: event.event_type === 'recurring' ? event.event_timezone : null,
  });

  return new Response(ics, {
    status: 200,
    headers: {
      ...corsHeaders(request),
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="${slug}.ics"`,
    },
  });
}
