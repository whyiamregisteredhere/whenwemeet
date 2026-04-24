// GET /api/events/:slug/long-poll — Long-poll for event updates
// Workers can handle short-lived long-poll (up to ~30s)
import { handleOptions, jsonResponse, errorResponse, now } from '../../_helpers.js';

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method === 'OPTIONS') return handleOptions(request);
  if (request.method !== 'GET') return errorResponse('Method not allowed', 405, request);

  const slug = params.slug;
  const url = new URL(request.url);
  const lastRevision = url.searchParams.get('revision') || '0';
  const timeoutMs = Math.min(30000, Math.max(1000, parseInt(url.searchParams.get('timeout') || '15000', 10)));

  const event = await env.DB.prepare('SELECT id, slug, title FROM events WHERE slug = ?').bind(slug).first();
  if (!event) return errorResponse('Event not found', 404, request);

  // In a Workers environment, we can't truly block and wait for changes.
  // Instead, compute a simple revision hash from the current state and return immediately
  // if different from the client's revision, or return after a short delay.
  const { results: participants } = await env.DB.prepare(
    'SELECT id FROM participants WHERE event_id = ?'
  ).bind(event.id).all();

  // Simple revision: participant count + latest availability count
  let totalVotes = 0;
  for (const p of participants) {
    const { results } = await env.DB.prepare(
      'SELECT COUNT(*) as c FROM availability WHERE participant_id = ?'
    ).bind(p.id).all();
    totalVotes += results[0]?.c || 0;
  }

  const revision = `${participants.length}:${totalVotes}`;

  if (revision !== lastRevision) {
    // State changed since last poll
    return jsonResponse({
      changed: true,
      revision,
      timestamp: now(),
    }, 200, request);
  }

  // No change — return not-modified hint
  // Client should re-poll after a delay
  return jsonResponse({
    changed: false,
    revision,
    timestamp: now(),
    retry_after_ms: 3000,
  }, 200, request);
}
